import "./loadEnv.js"; // Must be first — loads .env into process.env
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import bcrypt from "bcryptjs";
import geoip from "geoip-lite";
import { randomUUID } from "node:crypto";
import { db, parseRow, stringifyRow, FK_MAP } from "./db.js";
import { signToken, verifyToken, extractToken, signValue, checkSignedValue, isPublicPassword } from "./auth.js";
import { CARRIERS } from "./scrapers/carriers.js";
import { scrapeCarrier } from "./scrapers/runner.js";
import { fetchAdzunaJobs } from "./scrapers/adzuna.js";
import { fetchJobicyJobs } from "./scrapers/jobicy.js";
import { fetchUSAJobsJobs } from "./scrapers/usajobs.js";
import { registerScheduledTask } from "./scheduler.js";
import { resolveSlug, STATE_SLUGS, EQUIPMENT_SLUGS, ROUTE_SLUGS } from "../src/lib/seoSlugs.js";
import { fetchCareerjetJobs } from "./scrapers/careerjet.js";
import { fetchJSearchJobs } from "./scrapers/jsearch.js";
import { fetchIndeedJobs } from "./scrapers/indeed-rss.js";
import { fetchJobDataLakeJobs } from "./scrapers/jobdatalake.js";
import { fetchSerpApiJobs } from "./scrapers/serpapi.js";
import { registerAiSearch } from "./seo/aiSearch.js";
import { buildJobPostingJsonLd, jsonLdScript, stateCode, stateName as stateFullName, stateSlug } from "./seo/jobPosting.js";
import { registerExtraSources } from "./extraSources.js";
import type { ScrapedJob } from "./scrapers/types.js";
import { upsertJobs, refreshDedupeKeys, expireStaleJobs } from "./jobStore.js";
import {
  sendAdminLeadAlert,
  sendDriverConfirmation,
  sendQuickApplyAlert,
  sendDailyDigest,
} from "./email.js";
import { seedBlogPosts } from "./seeds/blog-posts.js";

// Auto-seed blog posts on every startup (INSERT OR IGNORE — never overwrites admin edits)
try { seedBlogPosts(); } catch (e) { console.warn("Blog seed skipped:", e); }

// ── DeepSeek AI helper (OpenAI-compatible, cheap) ──────────────────────
async function callDeepSeek(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  maxTokens = 1000,
): Promise<string> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey || apiKey === "sk-...") throw new Error("DEEPSEEK_API_KEY not set");
  const res = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: { "Authorization": `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "deepseek-chat", messages, max_tokens: maxTokens }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(`DeepSeek error ${res.status}: ${err.slice(0, 200)}`);
  }
  const data = await res.json() as any;
  return (data.choices?.[0]?.message?.content ?? "").trim();
}

// ── ntfy.sh push notifications ─────────────────────────────────────────
async function notifyAdmin(
  title: string,
  body: string,
  priority: "default" | "high" | "max" = "high",
  tags = "truck,busts_in_silhouette",
): Promise<void> {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return;
  try {
    await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: "POST",
      headers: {
        "Title": title,
        "Priority": priority,
        "Tags": tags,
        "Content-Type": "text/plain",
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.warn("ntfy notification failed:", (e as Error).message);
  }
}

const app = new Hono();

// /llms.txt, /llms-full.txt and IndexNow for AI search and Bing (server/seo/aiSearch.ts)
registerAiSearch(app, db);

// ── CORS ────────────────────────────────────────────────────────────────
app.use("*", cors({ origin: "*", allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"] }));

// ── Auth middleware (optional — sets c.var.user if valid token) ─────────
app.use("/api/*", async (c, next) => {
  const token = extractToken(c.req.header("authorization"));
  if (token) {
    const payload = verifyToken(token);
    if (payload) (c as any).user = payload;
  }
  await next();
});

function requireAuth(c: any) {
  if (!(c as any).user) return c.json({ message: "Unauthorized" }, 401);
  return null;
}

// nginx sets x-real-ip in production; x-forwarded-for is a fallback for
// other setups. Neither is present in local dev.
function getClientIp(c: any): string | null {
  return c.req.header("x-real-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
}

// Expands an IPv6 address's "::" shorthand and returns its first 4 hextets
// (the /64 prefix a home ISP/router typically delegates to one household —
// every device on that network gets its own suffix, but shares this
// prefix). Returns null for anything that doesn't parse as 8-or-fewer
// hextets with at most one "::", so callers fall back to exact matching.
function ipv6Prefix64(ip: string): string | null {
  const sides = ip.split("::");
  if (sides.length > 2) return null;
  const head = sides[0] ? sides[0].split(":").filter(Boolean) : [];
  const tail = sides.length === 2 && sides[1] ? sides[1].split(":").filter(Boolean) : [];

  let groups: string[];
  if (sides.length === 1) {
    if (head.length !== 8) return null;
    groups = head;
  } else {
    // "::" stands in for however many all-zero groups make the total 8 —
    // those zero groups have to be spliced in between head and tail, not
    // just dropped, or a prefix that only differs after the "::" (e.g. two
    // addresses in the same /64 but with different suffixes) would come
    // out wrong.
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null; // "::" must collapse at least one group
    groups = [...head, ...Array(missing).fill("0"), ...tail];
  }

  if (groups.length < 4) return null;
  try {
    return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":");
  } catch {
    return null;
  }
}

// Normalizes an IP into what we actually match/store: an IPv4 address as-is
// (a home network's devices typically share one public IPv4), or an IPv6
// address's /64 prefix (each device usually gets its own full address, but
// shares this much with the rest of the household) — so we never need the
// exact device address for IPv6 either, just enough to identify the network.
function ipMatchKey(ip: string): string {
  if (!ip.includes(":")) return `v4:${ip}`;
  const prefix = ipv6Prefix64(ip);
  return prefix ? `v6:${prefix}` : `v6raw:${ip}`;
}

const upsertAdminIp = db.prepare(
  `INSERT INTO admin_ips (ip, last_seen) VALUES (?, datetime('now'))
   ON CONFLICT(ip) DO UPDATE SET last_seen = datetime('now')`
);

function requireAdmin(c: any) {
  if ((c as any).adminOk) return null; // already checked by the /api/admin/* guard
  const user = (c as any).user;
  if (!user) return c.json({ message: "Unauthorized" }, 401);
  const row = db.prepare("SELECT is_admin FROM profiles WHERE id = ?").get(user.sub) as any;
  if (!row?.is_admin) return c.json({ message: "Forbidden" }, 403);

  // Every authenticated admin request refreshes this IP's last_seen, so the
  // ignore list in /api/track below always reflects wherever Nik is
  // currently signed in from — and a stale entry (he hasn't been signed in
  // from that IP in a while) ages out on its own, see ADMIN_IP_TTL. Stored
  // as ipMatchKey(), not the raw address, so an IPv6 entry only ever holds a
  // /64 network prefix, never one device's full address. Never exposed
  // through the generic /api/:table API (admin_ips isn't in ALLOWED_TABLES)
  // or returned to any client.
  const ip = getClientIp(c);
  if (ip) { try { upsertAdminIp.run(ipMatchKey(ip)); } catch { /* best-effort */ } }

  (c as any).adminOk = true;
  return null;
}

// Every /api/admin/* route needs an admin, even one whose handler forgets to
// call requireAdmin (the scrape debug route did).
app.use("/api/admin/*", async (c, next) => {
  const denied = requireAdmin(c);
  if (denied) return denied;
  await next();
});

// ── Login throttle ───────────────────────────────────────────────────────
// In-memory: at most 10 failed logins per IP (and per email) in 15 minutes.
const FAILED_LOGIN_WINDOW_MS = 15 * 60_000;
const FAILED_LOGIN_LIMIT = 10;
const failedLogins = new Map<string, number[]>();

function recentFailures(key: string): number {
  const now = Date.now();
  const list = (failedLogins.get(key) ?? []).filter((t) => now - t < FAILED_LOGIN_WINDOW_MS);
  if (list.length) failedLogins.set(key, list); else failedLogins.delete(key);
  return list.length;
}

function noteFailedLogin(...keys: string[]) {
  const now = Date.now();
  for (const k of keys) failedLogins.set(k, [...(failedLogins.get(k) ?? []), now]);
  if (failedLogins.size > 10_000) failedLogins.clear(); // crude memory cap
}

// ────────────────────────────────────────────────────────────────────────
// AUTH ROUTES
// ────────────────────────────────────────────────────────────────────────

app.post("/api/auth/register", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body?.email || !body?.password) return c.json({ message: "email and password required" }, 400);

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(body.email.toLowerCase().trim());
  if (existing) return c.json({ message: "Email already registered" }, 409);

  const id = randomUUID();
  const password_hash = await bcrypt.hash(body.password, 10);

  try {
    db.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)").run(id, body.email.toLowerCase(), password_hash);
  } catch (e: any) {
    return c.json({ message: "Failed to create account: " + (e?.message ?? "unknown error") }, 500);
  }

  // SQLite only accepts null | number | bigint | string | Buffer — convert everything else
  const toSqlite = (v: unknown): null | number | string => {
    if (v === null || v === undefined) return null;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "number" || typeof v === "string") return v;
    return String(v);
  };

  try {
    db.prepare(`
      INSERT INTO profiles
        (id, is_admin, has_cdl, full_name, phone, cdl_state, experience,
         endorsement_type, driver_type, preferred_route, preferred_equipment,
         home_time_preference, min_pay_expectation)
      VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      toSqlite(body.has_cdl !== false ? 1 : 0),
      toSqlite(body.full_name ?? null),
      toSqlite(body.phone ?? null),
      toSqlite(body.cdl_state ?? null),
      toSqlite(body.experience ?? null),
      toSqlite(body.endorsement_type ?? null),
      toSqlite(body.driver_type ?? "company_driver"),
      toSqlite(body.preferred_route ?? null),
      toSqlite(body.preferred_equipment ?? null),
      toSqlite(body.home_time_preference ?? null),
      toSqlite(body.min_pay_expectation ?? null),
    );
  } catch (e: any) {
    // Profile insert failed — still return success since user account was created
    console.error("[register] Profile insert failed:", e?.message);
  }

  const token = signToken({ sub: id, email: body.email, is_admin: false });
  const user = { id, email: body.email, created_at: new Date().toISOString(), is_admin: false };
  return c.json({ token, user });
});

app.post("/api/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body?.email || !body?.password) return c.json({ message: "email and password required" }, 400);

  const email = String(body.email).toLowerCase().trim();
  const ipKey = `ip:${getClientIp(c) ?? "unknown"}`;
  const emailKey = `email:${email}`;
  if (recentFailures(ipKey) >= FAILED_LOGIN_LIMIT || recentFailures(emailKey) >= FAILED_LOGIN_LIMIT) {
    return c.json({ message: "Too many failed sign-ins. Try again in 15 minutes." }, 429);
  }

  const row = db.prepare("SELECT u.*, p.is_admin FROM users u LEFT JOIN profiles p ON p.id = u.id WHERE u.email = ?").get(email) as any;
  if (!row) { noteFailedLogin(ipKey, emailKey); return c.json({ message: "Invalid email or password" }, 401); }

  const valid = await bcrypt.compare(String(body.password), row.password_hash);
  if (!valid) { noteFailedLogin(ipKey, emailKey); return c.json({ message: "Invalid email or password" }, 401); }

  // The old seed password is published in the repo, so it can't sign anyone in.
  if (isPublicPassword(String(body.password))) {
    console.warn(`[auth] refused a login with the published default password for ${email}`);
    return c.json({
      message: "This password is no longer accepted. Set a new one on the server with: npm run user:set-password -- " + email,
    }, 403);
  }

  const token = signToken({ sub: row.id, email: row.email, is_admin: !!row.is_admin });
  const user = { id: row.id, email: row.email, created_at: row.created_at, is_admin: !!row.is_admin };
  return c.json({ token, user });
});

app.get("/api/auth/me", (c) => {
  const denied = requireAuth(c); if (denied) return denied;
  const u = (c as any).user;
  const row = db.prepare("SELECT u.id, u.email, u.created_at FROM users u WHERE u.id = ?").get(u.sub) as any;
  if (!row) return c.json({ message: "Not found" }, 404);
  return c.json(row);
});

// Password reset request — returns success regardless (prevents email enumeration)
app.post("/api/auth/forgot-password", async (c) => {
  const body = await c.req.json().catch(() => ({})) as any;
  const email = (body.email ?? "").trim().toLowerCase();
  if (!email) return c.json({ error: "Email is required" }, 400);
  // For now, just acknowledge — a full email flow can be added later
  return c.json({ ok: true, message: "If that email exists, a reset link has been sent." });
});

// ────────────────────────────────────────────────────────────────────────
// Job Recommendations: personalized job matches based on driver profile
// GET /api/jobs/recommendations — requires auth, uses profile prefs
// ────────────────────────────────────────────────────────────────────────
app.get("/api/jobs/recommendations", (c) => {
  const denied = requireAuth(c); if (denied) return denied;
  const u = (c as any).user;

  const profile = db.prepare(
    "SELECT preferred_route, preferred_equipment, cdl_state, state, home_time_preference FROM profiles WHERE id = ?"
  ).get(u.sub) as any;

  if (!profile) return c.json([]);

  // Build a scored query: primary match on route+equipment, secondary on state
  const conditions: string[] = ["status = 'active'"];
  const params: any[] = [];

  const route     = profile.preferred_route;
  const equipment = profile.preferred_equipment;
  const state     = profile.cdl_state ?? profile.state;

  // Build a CASE score so most-relevant jobs float to top
  const scoreParts: string[] = [];
  if (route)     { scoreParts.push("CASE WHEN route_type = ? THEN 3 ELSE 0 END"); params.push(route); }
  if (equipment) { scoreParts.push("CASE WHEN equipment = ? THEN 2 ELSE 0 END"); params.push(equipment); }
  if (state)     { scoreParts.push("CASE WHEN state = ? THEN 1 ELSE 0 END"); params.push(state); }

  const scoreExpr = scoreParts.length > 0
    ? `(${scoreParts.join(" + ")}) AS match_score`
    : "0 AS match_score";

  // Must match at least one preference (score > 0) unless profile is bare
  const having = scoreParts.length > 0 ? "HAVING match_score > 0" : "";

  const jobs = db.prepare(
    `SELECT id, title, company, location, city, state, route_type, equipment, home_time, pay_rate, pay_period, created_at, ${scoreExpr}
     FROM jobs
     WHERE ${conditions.join(" AND ")}
     GROUP BY id
     ${having}
     ORDER BY match_score DESC, created_at DESC
     LIMIT 6`
  ).all(...params) as any[];

  return c.json(jobs);
});

// ────────────────────────────────────────────────────────────────────────
// RPC: AI content generation
// ────────────────────────────────────────────────────────────────────────
app.post("/api/rpc/generate-content", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const { campaign, count = 3 } = await c.req.json().catch(() => ({}));
  if (!campaign) return c.json({ message: "campaign required" }, 400);

  const jobType = campaign.job_type ?? "CDL Class A";
  const benefits = (campaign.benefits ?? []).join(", ") || "competitive pay, great benefits";
  const cta = campaign.cta ?? "Comment INTERESTED or DM to apply";
  const locations = (campaign.locations ?? []).slice(0, 5).join(", ") || "nationwide";

  let rawText: string;
  try {
    rawText = await callDeepSeek([
      { role: "system", content: "You are a copywriter for TruckDriverJobs.co. Write direct, credible Facebook posts that attract CDL drivers. No corporate fluff. Max 3 hashtags per post." },
      { role: "user", content: `Generate ${count} Facebook posts recruiting ${jobType} drivers.\nLocations: ${locations}\nBenefits: ${benefits}\nCTA: ${cta}\n${campaign.description ? `Details: ${campaign.description}` : ""}\n\nWrite ${count} distinct variants. Separate them with ---POST---\nEach post: 150-300 words. Different angles: pay/lifestyle, urgency, pain-point, Q&A style, social proof.` },
    ], 4096);
  } catch (e: any) {
    return c.json({ message: e.message ?? "AI generation failed" }, 500);
  }
  const posts = rawText.includes("---POST---")
    ? rawText.split("---POST---").map((s: string) => s.trim()).filter((s: string) => s.length > 50).slice(0, count)
    : [rawText.trim()];

  return c.json({ posts, raw: rawText });
});

// ────────────────────────────────────────────────────────────────────────
// GENERIC REST HANDLER
// ────────────────────────────────────────────────────────────────────────

// Anyone may read these. Everything else needs a login, and most of it needs admin.
const PUBLIC_TABLES = new Set(["jobs", "blog_posts", "service_providers", "seo_meta"]);
// Sites this admin tracks analytics/business data for. "tdj" is
// truckdriverjobs.co (this codebase); "eld" is the separate Sentry/ELD
// marketing site (Nikola0803/eld), which has no backend of its own and
// posts here across origins (CORS is open, see `cors()` above).
const TRACKED_SITES = new Set(["tdj", "eld"]);
function parseSite(raw: string | undefined | null): string {
  return raw && TRACKED_SITES.has(raw) ? raw : "tdj";
}

const ALLOWED_TABLES = new Set([
  "jobs", "profiles", "saved_jobs", "applications",
  "campaigns", "content_templates", "recruitment_groups",
  "queued_posts", "published_posts", "blog_posts", "analytics_events",
  "service_providers", "service_requests",
  "business_contacts", "outreach_campaigns", "seo_meta",
]);
// Tables a signed-in driver may read, limited to their own rows (by this column)
const OWNER_COLUMN: Record<string, string> = { saved_jobs: "user_id", applications: "user_id", profiles: "id" };
// What a signed-in driver may write on their own rows. Everything else is admin-only.
const OWNER_WRITES: Record<string, { insertColumns: string[]; canDelete: boolean }> = {
  saved_jobs: { insertColumns: ["job_id"], canDelete: true },
};
// Never returned or filtered on through the generic API, even for admins
const HIDDEN_COLUMNS = new Set(["password_hash"]);

class BadRequest extends Error {}

const columnCache = new Map<string, Set<string>>();
function columnsOf(table: string): Set<string> {
  let cols = columnCache.get(table);
  if (!cols) {
    // table names only ever come from ALLOWED_TABLES / FK_MAP, never straight from the request
    cols = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((r) => r.name as string));
    columnCache.set(table, cols);
  }
  return cols;
}

/** Column names are pasted into SQL, so every one must be a real, visible column of that table. */
function checkColumn(table: string, col: string): string {
  const name = String(col ?? "").trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || HIDDEN_COLUMNS.has(name) || !columnsOf(table).has(name)) {
    throw new BadRequest(`Unknown column: ${name.slice(0, 60)}`);
  }
  return name;
}

function isAdmin(c: any): boolean {
  const user = (c as any).user;
  if (!user) return false;
  const row = db.prepare("SELECT is_admin FROM profiles WHERE id = ?").get(user.sub) as any;
  return !!row?.is_admin;
}

// Parse PostgREST-style select: "*, campaigns(name), recruitment_groups(name, url)"
function parseSelectParam(selectStr: string, mainTable: string): {
  mainCols: string; // e.g. "qp.*"
  joins: Array<{ alias: string; table: string; fkCol: string; cols: string[] }>;
} {
  if (!selectStr || selectStr === "*") return { mainCols: `${mainTable}.*`, joins: [] };

  const parts: string[] = [];
  const joins: Array<{ alias: string; table: string; fkCol: string; cols: string[] }> = [];
  let depth = 0;
  let current = "";
  for (const ch of selectStr) {
    if (ch === "(" ) depth++;
    if (ch === ")" ) depth--;
    if (ch === "," && depth === 0) { parts.push(current.trim()); current = ""; }
    else current += ch;
  }
  if (current.trim()) parts.push(current.trim());

  const mainColParts: string[] = [];
  const fkMap = FK_MAP[mainTable] ?? {};

  for (const part of parts) {
    const joinMatch = part.match(/^(\w+)\((.+)\)$/);
    if (joinMatch) {
      const alias = joinMatch[1];  // e.g. "campaigns"
      // Only follow known foreign keys, and never into the users table
      const fkCol = Object.entries(fkMap).find(([, refTable]) => refTable === alias)?.[0];
      if (!fkCol || alias === "users") throw new BadRequest(`Cannot join ${alias.slice(0, 60)}`);
      const cols = joinMatch[2].split(",").map((s) => checkColumn(alias, s));
      joins.push({ alias, table: alias, fkCol, cols });
    } else if (part === "*") {
      mainColParts.push(`${mainTable}.*`);
    } else {
      mainColParts.push(`${mainTable}.${checkColumn(mainTable, part)}`);
    }
  }

  return {
    mainCols: mainColParts.length ? mainColParts.join(", ") : `${mainTable}.*`,
    joins,
  };
}

function buildSelect(table: string, query: Record<string, string | string[]>): { sql: string; cols: string[] } {
  const selectParam = typeof query.select === "string" ? query.select : "*";
  const { mainCols, joins } = parseSelectParam(selectParam, table);

  let selectCols = mainCols;
  const joinClauses: string[] = [];

  for (const j of joins) {
    const jCols = j.cols.map((col) => `${j.table}.${col} AS "__join_${j.alias}_${col}"`).join(", ");
    if (jCols) selectCols += `, ${jCols}`;
    joinClauses.push(`LEFT JOIN ${j.table} ON ${j.table}.id = ${table}.${j.fkCol}`);
  }

  let sql = `SELECT ${selectCols} FROM ${table}`;
  if (joinClauses.length) sql += " " + joinClauses.join(" ");

  return { sql, cols: joins.map((j) => j.alias) };
}

function buildWhere(table: string, query: Record<string, string | string[]>): { clause: string; params: any[] } {
  const skip = new Set(["select", "order", "limit", "offset", "count", "head"]);
  const conditions: string[] = [];
  const params: any[] = [];

  for (const [rawKey, rawVal] of Object.entries(query)) {
    if (skip.has(rawKey)) continue;
    const val = Array.isArray(rawVal) ? rawVal[0] : rawVal;
    if (typeof val !== "string") continue;
    const key = checkColumn(table, rawKey);
    if (val.startsWith("eq.")) { conditions.push(`${table}.${key} = ?`); params.push(val.slice(3)); }
    else if (val.startsWith("neq.")) { conditions.push(`${table}.${key} != ?`); params.push(val.slice(4)); }
    else if (val.startsWith("is.")) {
      const v = val.slice(3);
      conditions.push(`${table}.${key} IS ${v === "null" ? "NULL" : "NOT NULL"}`);
    }
    else if (val.startsWith("in.(")) {
      const items = val.slice(4, -1).split(",").map((s) => s.trim());
      conditions.push(`${table}.${key} IN (${items.map(() => "?").join(",")})`);
      params.push(...items);
    }
    else if (val.startsWith("gte.")) { conditions.push(`${table}.${key} >= ?`); params.push(val.slice(4)); }
    else if (val.startsWith("lte.")) { conditions.push(`${table}.${key} <= ?`); params.push(val.slice(4)); }
    else if (val.startsWith("like.")) { conditions.push(`${table}.${key} LIKE ?`); params.push(val.slice(5)); }
  }

  return { clause: conditions.length ? " WHERE " + conditions.join(" AND ") : "", params };
}

/** Adds a condition to an existing WHERE clause (or starts one). */
function andWhere(where: { clause: string; params: any[] }, condition: string, ...values: any[]) {
  return {
    clause: where.clause ? `${where.clause} AND ${condition}` : ` WHERE ${condition}`,
    params: [...where.params, ...values],
  };
}

function buildOrder(table: string, query: Record<string, string | string[]>): string {
  const orderParam = query.order;
  if (!orderParam) return "";
  const orders = Array.isArray(orderParam) ? orderParam : [orderParam];
  const clauses = orders.map((o) => {
    const [col, dir] = o.split(".");
    return `${table}.${checkColumn(table, col)} ${dir === "desc" ? "DESC" : "ASC"}`;
  });
  return " ORDER BY " + clauses.join(", ");
}

/** Positive whole number from a query param, or null. */
function toCount(value: string | undefined): number | null {
  const n = parseInt(value ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// Reconstruct nested join objects from flat "__join_alias_col" columns
function nestJoinCols(row: Record<string, any>, joinAliases: string[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    const joinMatch = k.match(/^__join_(\w+)_(.+)$/);
    if (joinMatch) {
      const alias = joinMatch[1];
      const col = joinMatch[2];
      if (!out[alias]) out[alias] = {};
      out[alias][col] = v;
    } else {
      out[k] = v;
    }
  }
  return out;
}

// Health check — must be before generic /api/:table handlers
app.get("/api/health", (c) => {
  const jobs = (db.prepare("SELECT COUNT(*) as n FROM jobs WHERE status = 'active'").get() as any).n;
  const leads = (db.prepare("SELECT COUNT(*) as n FROM leads").get() as any).n;
  const users = (db.prepare("SELECT COUNT(*) as n FROM users").get() as any).n;
  const latestJob = db.prepare("SELECT created_at FROM jobs WHERE status = 'active' ORDER BY created_at DESC LIMIT 1").get() as any;
  return c.json({ ok: true, db: "sqlite", version: "1.0.0", stats: { activeJobs: jobs, leads, users, latestJobAt: latestJob?.created_at ?? null } });
});

// Known crawlers, uptime/SEO checkers, and headless/automation tooling —
// including our own Playwright/Puppeteer test runs. This is a best-effort
// user-agent check, not a guarantee: it won't catch a bot that spoofs a
// normal browser UA, so some automated traffic will still get through.
// Flagged rows are kept (never deleted) and just excluded from the admin's
// read-side aggregates by default — see excluded_reason in server/db.ts.
const BOT_UA_PATTERN = /bot|crawl|spider|slurp|headless|phantom|playwright|puppeteer|selenium|lighthouse|pingdom|uptimerobot|facebookexternalhit|bingpreview|ahrefsbot|semrushbot|mj12bot|dotbot|curl\/|wget\/|python-requests|go-http-client|axios\/|node-fetch/i;

// How long an admin's IP keeps being excluded after we last saw them signed
// in from it (see requireAdmin's upsertAdminIp above) — a browsing session
// today still excludes that IP a month from now even if Nik doesn't open
// /admin again for a while, but a long-stale entry (he moved, changed ISPs,
// that was a coffee shop) eventually stops matching on its own rather than
// silently excluding whoever has that IP next.
const ADMIN_IP_TTL_DAYS = 30;
const isKnownAdminIp = db.prepare(
  `SELECT 1 FROM admin_ips WHERE ip = ? AND last_seen >= datetime('now', '-${ADMIN_IP_TTL_DAYS} days')`
);

/** POST /api/track — public, unauthenticated site-wide analytics event capture (pageviews, clicks, etc.) */
app.post("/api/track", async (c) => {
  const body = await c.req.json().catch(() => ({} as any));
  const {
    event_type = "pageview",
    session_id = null,
    path = null,
    referrer = null,
    utm_source = null,
    utm_medium = null,
    utm_campaign = null,
    metadata = {},
    site = "tdj",
  } = body || {};

  if (!event_type) return c.json({ message: "event_type required" }, 400);

  let referrer_domain: string | null = null;
  if (referrer) {
    try { referrer_domain = new URL(referrer).hostname.replace(/^www\./, ""); } catch { /* not a valid URL, ignore */ }
  }

  const user_agent = c.req.header("user-agent") ?? null;

  // Geo is looked up locally (geoip-lite ships its own offline database —
  // no outbound call, no third-party service sees visitor IPs) and only the
  // resolved country/region/city are persisted; the IP itself is never
  // stored on the row. nginx sets X-Real-IP in production; X-Forwarded-For
  // is a fallback for other setups. Neither is present in local dev, so geo
  // is just null there. The IP is used below only to check it against the
  // admin_ips ignore list (also never stored on the row) — not persisted
  // anywhere alongside this visit.
  const clientIp = getClientIp(c);
  let country: string | null = null, region: string | null = null, city: string | null = null;
  if (clientIp) {
    try {
      const geo = geoip.lookup(clientIp);
      if (geo) {
        country = geo.country ?? null;
        region = geo.region ?? null;
        city = geo.city ?? null;
      }
    } catch { /* bad/unparseable IP — leave geo null */ }
  }

  // "site" is a free-text tag, not an auth boundary — anyone can claim any
  // value here, same as any other field on this public endpoint. It only
  // ever drives which admin dashboard a row is grouped under, nothing
  // privileged. Non-string/empty values fall back to 'tdj' rather than
  // letting bad data create a stray workspace.
  const siteTag = typeof site === "string" && site.trim() ? site.trim().slice(0, 32) : "tdj";

  // Checked in this order because an admin-IP match is a hard exclusion
  // (it's Nik, browsing from wherever he was last signed in from — or, for
  // IPv6, the same /64 network, see ipMatchKey) — no point also labeling it
  // "bot". Doesn't catch a phone on mobile data (a different network than
  // his home wifi) — the ?tdj_optout= opt-out in src/lib/analytics.ts
  // covers that instead.
  const excludedReason: "admin_ip" | "bot" | null = clientIp && isKnownAdminIp.get(ipMatchKey(clientIp))
    ? "admin_ip"
    : (user_agent && BOT_UA_PATTERN.test(user_agent) ? "bot" : null);

  db.prepare(
    `INSERT INTO analytics_events (event_type, session_id, path, referrer, referrer_domain, utm_source, utm_medium, utm_campaign, user_agent, metadata, country, region, city, site, excluded_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    event_type, session_id, path, referrer, referrer_domain,
    utm_source, utm_medium, utm_campaign, user_agent, JSON.stringify(metadata ?? {}),
    country, region, city, siteTag, excludedReason
  );

  return c.json({ ok: true });
});

/** GET /api/admin/analytics/site — admin-only aggregated site analytics (visitors, top pages, referrers, UTM sources) */
app.get("/api/admin/analytics/site", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const daysParam = parseInt(c.req.query("days") ?? "30", 10);
  const days = Number.isFinite(daysParam) && daysParam > 0 ? daysParam : 30;
  const since = `datetime('now', '-${days} days')`;
  // The immediately preceding period of equal length, for the "vs last
  // period" deltas on the stat cards — e.g. days=30 compares to the 30 days
  // before that.
  const prevSince = `datetime('now', '-${days * 2} days')`;
  const prevUntil = since;
  const site = parseSite(c.req.query("site"));

  const totals = db.prepare(
    `SELECT
       COUNT(*) as pageviews,
       COUNT(DISTINCT session_id) as visitors
     FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${since} AND site = ? AND excluded_reason IS NULL`
  ).get(site) as { pageviews: number; visitors: number };

  const prevTotals = db.prepare(
    `SELECT
       COUNT(*) as pageviews,
       COUNT(DISTINCT session_id) as visitors
     FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${prevSince} AND created_at < ${prevUntil} AND site = ? AND excluded_reason IS NULL`
  ).get(site) as { pageviews: number; visitors: number };

  const byDay = db.prepare(
    `SELECT date(created_at) as day,
            COUNT(*) as pageviews,
            COUNT(DISTINCT session_id) as visitors
     FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${since} AND site = ? AND excluded_reason IS NULL
     GROUP BY day ORDER BY day ASC`
  ).all(site);

  // Same shape as byDay but for the prior period, indexed by day-offset
  // (0 = first day of that period) rather than calendar date, so the chart
  // can line it up day-for-day against the current period regardless of
  // which actual dates each one falls on.
  const prevByDay = db.prepare(
    `SELECT CAST(julianday(date(created_at)) - julianday(date(${prevSince})) AS INTEGER) as offset,
            COUNT(*) as pageviews,
            COUNT(DISTINCT session_id) as visitors
     FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${prevSince} AND created_at < ${prevUntil} AND site = ? AND excluded_reason IS NULL
     GROUP BY offset ORDER BY offset ASC`
  ).all(site);

  const topPages = db.prepare(
    `SELECT path, COUNT(*) as views, COUNT(DISTINCT session_id) as visitors
     FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${since} AND path IS NOT NULL AND site = ? AND excluded_reason IS NULL
     GROUP BY path ORDER BY views DESC LIMIT 15`
  ).all(site);

  const topReferrers = db.prepare(
    `SELECT referrer_domain, COUNT(*) as visits
     FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${since}
       AND referrer_domain IS NOT NULL AND referrer_domain != '' AND site = ? AND excluded_reason IS NULL
     GROUP BY referrer_domain ORDER BY visits DESC LIMIT 15`
  ).all(site);

  const directCount = db.prepare(
    `SELECT COUNT(*) as c FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${since}
       AND (referrer IS NULL OR referrer = '') AND site = ? AND excluded_reason IS NULL`
  ).get(site) as { c: number };

  const utmSources = db.prepare(
    `SELECT utm_source, COUNT(*) as visits
     FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${since}
       AND utm_source IS NOT NULL AND utm_source != '' AND site = ? AND excluded_reason IS NULL
     GROUP BY utm_source ORDER BY visits DESC LIMIT 10`
  ).all(site);

  const utmCampaigns = db.prepare(
    `SELECT utm_campaign, COUNT(*) as visits
     FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${since}
       AND utm_campaign IS NOT NULL AND utm_campaign != '' AND site = ? AND excluded_reason IS NULL
     GROUP BY utm_campaign ORDER BY visits DESC LIMIT 10`
  ).all(site);

  // "leads" and "jobs" are truckdriverjobs.co's driver-recruitment tables —
  // they have no site column because they only ever belong to tdj. For the
  // eld workspace, the equivalent "leads" are business_contacts rows.
  const leadsByDay = site === "tdj"
    ? db.prepare(
        `SELECT date(created_at) as day, COUNT(*) as leads
         FROM leads WHERE created_at >= ${since}
         GROUP BY day ORDER BY day ASC`
      ).all()
    : db.prepare(
        `SELECT date(created_at) as day, COUNT(*) as leads
         FROM business_contacts WHERE created_at >= ${since} AND site = ?
         GROUP BY day ORDER BY day ASC`
      ).all(site);

  // Prior period, offset-indexed like prevByDay above.
  const prevLeadsByDay = site === "tdj"
    ? db.prepare(
        `SELECT CAST(julianday(date(created_at)) - julianday(date(${prevSince})) AS INTEGER) as offset, COUNT(*) as leads
         FROM leads WHERE created_at >= ${prevSince} AND created_at < ${prevUntil}
         GROUP BY offset ORDER BY offset ASC`
      ).all()
    : db.prepare(
        `SELECT CAST(julianday(date(created_at)) - julianday(date(${prevSince})) AS INTEGER) as offset, COUNT(*) as leads
         FROM business_contacts WHERE created_at >= ${prevSince} AND created_at < ${prevUntil} AND site = ?
         GROUP BY offset ORDER BY offset ASC`
      ).all(site);

  const leadTotals = site === "tdj"
    ? (db.prepare(`SELECT COUNT(*) as total FROM leads WHERE created_at >= ${since}`).get() as { total: number })
    : (db.prepare(`SELECT COUNT(*) as total FROM business_contacts WHERE created_at >= ${since} AND site = ?`).get(site) as { total: number });

  const prevLeadTotals = site === "tdj"
    ? (db.prepare(`SELECT COUNT(*) as total FROM leads WHERE created_at >= ${prevSince} AND created_at < ${prevUntil}`).get() as { total: number })
    : (db.prepare(`SELECT COUNT(*) as total FROM business_contacts WHERE created_at >= ${prevSince} AND created_at < ${prevUntil} AND site = ?`).get(site) as { total: number });

  const jobViewsByPath = site === "tdj"
    ? db.prepare(
        `SELECT path, COUNT(*) as views
         FROM analytics_events
         WHERE event_type = 'pageview' AND path LIKE '/jobs/%' AND created_at >= ${since} AND site = ? AND excluded_reason IS NULL
         GROUP BY path ORDER BY views DESC LIMIT 10`
      ).all(site)
    : [];

  const categoryStats = site === "tdj"
    ? db.prepare(
        `SELECT category, COUNT(*) as count FROM jobs WHERE status = 'active' AND category IS NOT NULL
         GROUP BY category ORDER BY count DESC`
      ).all()
    : [];

  const cdlClassStats = site === "tdj"
    ? db.prepare(
        `SELECT cdl_class, COUNT(*) as count FROM jobs WHERE status = 'active' AND cdl_class IS NOT NULL
         GROUP BY cdl_class ORDER BY count DESC`
      ).all()
    : [];

  const leadCdlStats = site === "tdj"
    ? db.prepare(
        `SELECT cdl_class, COUNT(*) as count FROM leads WHERE created_at >= ${since}
         GROUP BY cdl_class ORDER BY count DESC`
      ).all()
    : [];

  return c.json({
    days,
    pageviews: totals.pageviews ?? 0,
    visitors: totals.visitors ?? 0,
    directVisits: directCount.c ?? 0,
    totalLeads: leadTotals.total ?? 0,
    byDay,
    leadsByDay,
    topPages,
    topReferrers,
    utmSources,
    utmCampaigns,
    jobViewsByPath,
    categoryStats,
    cdlClassStats,
    leadCdlStats,
    prevPageviews: prevTotals.pageviews ?? 0,
    prevVisitors: prevTotals.visitors ?? 0,
    prevTotalLeads: prevLeadTotals.total ?? 0,
    prevByDay,
    prevLeadsByDay,
  });
});

/** GET /api/admin/analytics/live — real-time active sessions + recent events */
app.get("/api/admin/analytics/live", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const site = parseSite(c.req.query("site"));

  const activeRow = db.prepare(
    `SELECT COUNT(DISTINCT session_id) as active FROM analytics_events WHERE created_at >= datetime('now', '-5 minutes') AND site = ? AND excluded_reason IS NULL`
  ).get(site) as { active: number };

  const recentEvents = db.prepare(
    `SELECT event_type, session_id, path, referrer_domain, utm_source, user_agent, created_at
     FROM analytics_events
     WHERE created_at >= datetime('now', '-30 minutes') AND site = ? AND excluded_reason IS NULL
     ORDER BY created_at DESC LIMIT 100`
  ).all(site);

  const byPage = db.prepare(
    `SELECT path, COUNT(DISTINCT session_id) as viewers
     FROM analytics_events
     WHERE created_at >= datetime('now', '-5 minutes') AND path IS NOT NULL AND site = ? AND excluded_reason IS NULL
     GROUP BY path ORDER BY viewers DESC LIMIT 10`
  ).all(site);

  const bySource = db.prepare(
    `SELECT COALESCE(NULLIF(utm_source,''), NULLIF(referrer_domain,''), 'Direct') as source,
            COUNT(DISTINCT session_id) as viewers
     FROM analytics_events
     WHERE created_at >= datetime('now', '-5 minutes') AND site = ? AND excluded_reason IS NULL
     GROUP BY source ORDER BY viewers DESC LIMIT 10`
  ).all(site);

  return c.json({ activeSessions: activeRow.active ?? 0, recentEvents, byPage, bySource });
});

/** GET /api/admin/analytics/sources — traffic breakdown by dimension */
app.get("/api/admin/analytics/sources", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const daysParam = parseInt(c.req.query("days") ?? "30", 10);
  const days = Number.isFinite(daysParam) && daysParam > 0 ? daysParam : 30;
  const since = `datetime('now', '-${days} days')`;
  const site = parseSite(c.req.query("site"));

  const VALID_DIMS = new Set(["referrer_domain", "utm_source", "utm_medium", "utm_campaign"]);
  const dimParam = c.req.query("dim") ?? "referrer_domain";
  const dim = VALID_DIMS.has(dimParam) ? dimParam : "referrer_domain";

  const rows = db.prepare(
    `SELECT ${dim} as key,
            COUNT(DISTINCT session_id) as visitors,
            COUNT(*) as visits,
            COUNT(CASE WHEN path LIKE '/jobs/%' AND path != '/jobs' THEN 1 END) as job_views,
            COUNT(DISTINCT CASE WHEN path LIKE '/jobs/%' AND path != '/jobs' THEN session_id END) as job_viewers
     FROM analytics_events
     WHERE event_type = 'pageview' AND created_at >= ${since}
       AND ${dim} IS NOT NULL AND ${dim} != '' AND site = ? AND excluded_reason IS NULL
     GROUP BY key ORDER BY visitors DESC LIMIT 50`
  ).all(site);

  return c.json({ dim, rows });
});

/** GET /api/admin/analytics/funnel — conversion funnel data */
app.get("/api/admin/analytics/funnel", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const daysParam = parseInt(c.req.query("days") ?? "30", 10);
  const days = Number.isFinite(daysParam) && daysParam > 0 ? daysParam : 30;
  const since = `datetime('now', '-${days} days')`;
  const site = parseSite(c.req.query("site"));

  const visitedRow = db.prepare(
    `SELECT COUNT(DISTINCT session_id) as visited FROM analytics_events WHERE created_at >= ${since} AND site = ? AND excluded_reason IS NULL`
  ).get(site) as { visited: number };

  const jobViewedRow = db.prepare(
    `SELECT COUNT(DISTINCT session_id) as job_viewed
     FROM analytics_events
     WHERE path LIKE '/jobs/%' AND path != '/jobs' AND created_at >= ${since} AND site = ? AND excluded_reason IS NULL`
  ).get(site) as { job_viewed: number };

  // "leads" and "applications" are tdj's driver-recruitment tables — they
  // have no site column. For eld, "submitted lead" is a business_contacts
  // row, and there's no Quick Apply equivalent, so that step is dropped.
  const steps = site === "tdj"
    ? (() => {
        const leadsRow = db.prepare(`SELECT COUNT(*) as leads FROM leads WHERE created_at >= ${since}`).get() as { leads: number };
        const appliedRow = db.prepare(`SELECT COUNT(*) as applied FROM applications WHERE created_at >= ${since}`).get() as { applied: number };
        return [
          { label: "Visited site", value: visitedRow.visited ?? 0 },
          { label: "Viewed a job", value: jobViewedRow.job_viewed ?? 0 },
          { label: "Submitted lead", value: leadsRow.leads ?? 0 },
          { label: "Quick applied", value: appliedRow.applied ?? 0 },
        ];
      })()
    : (() => {
        const contactsRow = db.prepare(`SELECT COUNT(*) as leads FROM business_contacts WHERE created_at >= ${since} AND site = ?`).get(site) as { leads: number };
        return [
          { label: "Visited site", value: visitedRow.visited ?? 0 },
          { label: "Viewed a page", value: jobViewedRow.job_viewed ?? 0 },
          { label: "Submitted contact", value: contactsRow.leads ?? 0 },
        ];
      })();

  const byChannel = db.prepare(
    `SELECT COALESCE(NULLIF(utm_source,''), NULLIF(referrer_domain,''), 'Direct') as channel,
            COUNT(DISTINCT session_id) as visited,
            COUNT(DISTINCT CASE WHEN path LIKE '/jobs/%' AND path != '/jobs' THEN session_id END) as jobViewed
     FROM analytics_events WHERE created_at >= ${since} AND site = ? AND excluded_reason IS NULL
     GROUP BY channel ORDER BY visited DESC LIMIT 10`
  ).all(site).map((r: any) => ({ ...r, leads: 0 }));

  return c.json({ steps, byChannel });
});

/**
 * GET /api/admin/analytics/goals — every distinct event_type we log counts as
 * a "goal" (pageview included), with visitors/visits and conversion rate
 * against total site visitors in range. Same idea as peptide-saas's goals
 * dashboard, adapted to this site's existing analytics_events table — no new
 * instrumentation needed since every event already funnels through it.
 */
app.get("/api/admin/analytics/goals", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const daysParam = parseInt(c.req.query("days") ?? "30", 10);
  const days = Number.isFinite(daysParam) && daysParam > 0 ? daysParam : 30;
  const since = `datetime('now', '-${days} days')`;
  // ?site= scopes to one property's events; omit (or "all") to combine every
  // site this admin tracks. Each row is tagged at ingest time in /api/track.
  const site = c.req.query("site");
  const siteFilter = site && site !== "all" ? " AND site = ?" : "";
  const siteParams = site && site !== "all" ? [site] : [];

  const totalsRow = db.prepare(
    `SELECT COUNT(DISTINCT session_id) as visitors, COUNT(*) as visits
     FROM analytics_events WHERE created_at >= ${since} AND excluded_reason IS NULL${siteFilter}`
  ).get(...siteParams) as { visitors: number; visits: number };

  const rows = db.prepare(
    `SELECT event_type as name,
            COUNT(DISTINCT session_id) as visitors,
            COUNT(*) as visits
     FROM analytics_events
     WHERE created_at >= ${since} AND event_type IS NOT NULL AND event_type != '' AND excluded_reason IS NULL${siteFilter}
     GROUP BY event_type ORDER BY visitors DESC LIMIT 50`
  ).all(...siteParams);

  return c.json({ totals: totalsRow, rows });
});

/**
 * GET /api/admin/analytics/map — visitor geography by country, plus a
 * per-country city breakdown. Built from the country/region/city columns
 * populated at ingest time (see /api/track) via a local geoip-lite lookup —
 * no outbound calls, no visitor IPs ever leave the server or get stored.
 */
app.get("/api/admin/analytics/map", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const daysParam = parseInt(c.req.query("days") ?? "30", 10);
  const days = Number.isFinite(daysParam) && daysParam > 0 ? daysParam : 30;
  const since = `datetime('now', '-${days} days')`;
  // ?site= scopes to one property's events; omit (or "all") to combine every
  // site this admin tracks. Each row is tagged at ingest time in /api/track.
  const site = c.req.query("site");
  const siteFilter = site && site !== "all" ? " AND site = ?" : "";
  const siteParams = site && site !== "all" ? [site] : [];

  const countries = db.prepare(
    `SELECT country as key,
            COUNT(DISTINCT session_id) as visitors,
            COUNT(*) as visits
     FROM analytics_events
     WHERE created_at >= ${since} AND country IS NOT NULL AND country != '' AND excluded_reason IS NULL${siteFilter}
     GROUP BY country ORDER BY visitors DESC LIMIT 50`
  ).all(...siteParams);

  const cities = db.prepare(
    `SELECT country, city,
            COUNT(DISTINCT session_id) as visitors,
            COUNT(*) as visits
     FROM analytics_events
     WHERE created_at >= ${since} AND city IS NOT NULL AND city != '' AND excluded_reason IS NULL${siteFilter}
     GROUP BY country, city ORDER BY visitors DESC LIMIT 100`
  ).all(...siteParams);

  const unknownRow = db.prepare(
    `SELECT COUNT(DISTINCT session_id) as visitors
     FROM analytics_events
     WHERE created_at >= ${since} AND (country IS NULL OR country = '') AND excluded_reason IS NULL${siteFilter}`
  ).get(...siteParams) as { visitors: number };

  return c.json({ countries, cities, unknownVisitors: unknownRow.visitors ?? 0 });
});

/** GET /api/admin/analytics/sessions — paginated session list */
app.get("/api/admin/analytics/sessions", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const daysParam = parseInt(c.req.query("days") ?? "30", 10);
  const days = Number.isFinite(daysParam) && daysParam > 0 ? daysParam : 30;
  const since = `datetime('now', '-${days} days')`;
  const site = parseSite(c.req.query("site"));

  const sessions = db.prepare(
    `SELECT session_id,
            MIN(created_at) as first_seen,
            MAX(created_at) as last_seen,
            COUNT(*) as pageviews,
            GROUP_CONCAT(DISTINCT path) as paths,
            MAX(referrer_domain) as referrer_domain,
            MAX(utm_source) as utm_source,
            MAX(user_agent) as user_agent
     FROM analytics_events
     WHERE created_at >= ${since} AND session_id IS NOT NULL AND site = ? AND excluded_reason IS NULL
     GROUP BY session_id
     ORDER BY last_seen DESC LIMIT 200`
  ).all(site);

  return c.json({ sessions });
});

/** GET /api/admin/analytics/gsc — Google Search Console keyword rankings via service account */
app.get("/api/admin/analytics/gsc", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  // One GCP service account (GSC_KEY_JSON) can be granted access to more
  // than one Search Console property, so only the property URL needs to
  // vary per site: ?site=eld reads GSC_SITE_URL_ELD. The unsuffixed
  // GSC_SITE_URL is truckdriverjobs.co's own property and must never be
  // used as a fallback for another site — if GSC_SITE_URL_ELD isn't set,
  // Sentry/ELD's Rankings tab must show "not configured", not
  // truckdriverjobs.co's real search data under the wrong workspace.
  const keyJson = process.env.GSC_KEY_JSON;
  const site = c.req.query("site");
  const siteUrl = !site || site === "tdj" || site === "all"
    ? process.env.GSC_SITE_URL
    : process.env[`GSC_SITE_URL_${site.toUpperCase()}`];

  if (!keyJson || !siteUrl) {
    return c.json({ configured: false, rows: [] });
  }

  try {
    const sa = JSON.parse(keyJson);
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
    const claim = Buffer.from(JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/webmasters.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })).toString("base64url");
    const { createSign } = await import("node:crypto");
    const sign = createSign("RSA-SHA256");
    sign.update(`${header}.${claim}`);
    const sig = sign.sign(sa.private_key, "base64url");
    const jwt = `${header}.${claim}.${sig}`;

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
      signal: AbortSignal.timeout(15_000),
    });
    const tokenData = await tokenRes.json() as any;
    if (!tokenRes.ok) throw new Error(tokenData.error_description ?? "token exchange failed");

    const days = parseInt(c.req.query("days") ?? "28", 10);
    const endDate = new Date().toISOString().slice(0, 10);
    const startDate = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

    const gscRes = await fetch(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${tokenData.access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ startDate, endDate, dimensions: ["query"], rowLimit: 50, startRow: 0 }),
      signal: AbortSignal.timeout(20_000),
    });
    const gscData = await gscRes.json() as any;
    if (!gscRes.ok) throw new Error(gscData.error?.message ?? "GSC API error");

    return c.json({ configured: true, rows: gscData.rows ?? [] });
  } catch (e: any) {
    return c.json({ configured: true, error: e.message, rows: [] }, 200);
  }
});

/** POST /api/quick-apply — Quick Apply from job detail page, saves application + notifies admin */
app.post("/api/quick-apply", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const {
    fullName, email, phone, hasCdl, cdlClass, cdlState, endorsements,
    experience, routeType, equipment, homeTimePreference, minPay,
    jobId, jobTitle, jobCompany,
  } = body as any;

  if (!fullName || !phone) return c.json({ message: "Name and phone required" }, 400);

  const now = new Date().toISOString();

  // Save to applications table — persist every field the Quick Apply form
  // collects. CDL status and experience used to be sent only in the push
  // notification text and silently dropped from the database; preference
  // fields (route/equipment/home time/pay/endorsements) are new.
  try {
    db.prepare(`
      INSERT INTO applications (
        job_id, status, applicant_name, applicant_email, applicant_phone,
        has_cdl, cdl_class, cdl_state, endorsements, experience,
        preferred_route, preferred_equipment, home_time_preference, min_pay_expectation,
        consent_given, created_at
      )
      VALUES (?, 'submitted', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      jobId ?? null, fullName, email ?? null, phone,
      hasCdl ? 1 : 0, cdlClass ?? null, cdlState ?? null,
      JSON.stringify(endorsements ?? []), experience ?? null,
      routeType ?? null, equipment ?? null, homeTimePreference ?? null, minPay ?? null,
      now,
    );
  } catch (e) {
    console.error("[QuickApply] DB insert failed:", e);
  }

  // Push notification for quick apply
  notifyAdmin(
    `🚛 Quick Apply: ${jobTitle ?? "CDL Driver"}`,
    `${fullName} · 📞 ${phone}\n${jobCompany ?? ""} — ${jobTitle ?? ""}\n` +
      `CDL: ${hasCdl ? (cdlClass ? `Class ${cdlClass}` : "Yes") : "No"} · ${experience ?? ""}\n` +
      [
        routeType ? `Route: ${routeType}` : null,
        equipment ? `Equipment: ${equipment}` : null,
        homeTimePreference ? `Home time: ${homeTimePreference}` : null,
        minPay ? `Min pay: ${minPay}` : null,
      ].filter(Boolean).join(" · "),
    "max",
    "truck,white_check_mark",
  ).catch(() => {});

  // Fire admin notification in background
  sendQuickApplyAlert({
    applicantName: fullName,
    applicantEmail: email ?? "",
    applicantPhone: phone,
    experience: experience ?? "Unknown",
    hasCdl: hasCdl ?? true,
    jobTitle: jobTitle ?? "CDL Driver",
    jobCompany: jobCompany ?? "Unknown",
    jobId: jobId ?? 0,
  }).catch(console.error);

  return c.json({ ok: true });
});

/** POST /api/service-requests — public "looking for a service" lead submission.
 *  Always lands as status='pending' for team review (anti-scam check) before
 *  it's worked or shown anywhere. The admin push notification is the only
 *  place the full lead (name/phone/email) appears until our team approves it. */
app.post("/api/service-requests", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const { name, phone, email, category, description, city, state } = body as any;

  if (!name || !phone || !category) return c.json({ message: "Name, phone, and category required" }, 400);

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO service_requests (name, email, phone, category, description, city, state, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(name, email ?? null, phone, category, description ?? null, city ?? null, state ?? null, now, now);

  notifyAdmin(
    `🔧 Service Request: ${category}`,
    `${name} · 📞 ${phone}${email ? ` · ${email}` : ""}\n${[city, state].filter(Boolean).join(", ")}\n${description ?? ""}\n\nPending review in admin → Directory → Requests.`,
    "max",
    "mag,bulb",
  ).catch(() => {});

  return c.json({ ok: true });
});

/** GET /api/service-requests/public — anonymized feed of requests that passed
 *  review and were released ("unlocked") to be shown publicly. No contact
 *  info is ever returned here — only approved, worked leads stay private. */
app.get("/api/service-requests/public", (c) => {
  const rows = db.prepare(`
    SELECT id, category, description, city, state, created_at
    FROM service_requests
    WHERE status = 'unlocked'
    ORDER BY created_at DESC
    LIMIT 100
  `).all();
  return c.json(rows);
});

/**
 * POST /api/business/contact — public, unauthenticated enquiry capture for
 * any tracked site's contact form (currently the eld/Sentry marketing site,
 * which has no backend of its own). Writes straight into business_contacts
 * so it shows up in the admin's Business > Enquiries tab, same as tdj's own
 * enquiries, scoped by `site`.
 */
app.post("/api/business/contact", async (c) => {
  const body = await c.req.json().catch(() => ({} as any));
  const {
    name, email, phone, company,
    type = "enquiry", channel = "website", message,
    site: rawSite = "tdj",
    session_id,
  } = body || {};

  if (!name || (!email && !phone)) {
    return c.json({ message: "Name and either email or phone are required" }, 400);
  }

  const site = parseSite(rawSite);
  // Optional: the submitting form's analytics session id (same one used for
  // /api/track), so this enquiry can be matched up with that session's
  // browsing history later. Capped as a sanity bound, never trusted blindly.
  const sessionId = typeof session_id === "string" && session_id.length > 0 && session_id.length <= 128
    ? session_id
    : null;
  const now = new Date().toISOString();
  const info = db.prepare(`
    INSERT INTO business_contacts (name, email, phone, company, type, channel, status, message, site, session_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?)
  `).run(name, email ?? null, phone ?? null, company ?? null, type, channel, message ?? null, site, sessionId, now, now);

  notifyAdmin(
    `📬 New ${site} enquiry: ${name}`,
    `${[email, phone].filter(Boolean).join(" · ")}${company ? ` · ${company}` : ""}\n${message ?? ""}\n\nIn admin → Business → Enquiries.`,
    "default",
    "envelope",
  ).catch(() => {});

  return c.json({ ok: true, id: info.lastInsertRowid });
});

/**
 * GET /api/fmcsa/carrier/:dotNumber — public, unauthenticated. Looks up a
 * carrier's real public safety record from FMCSA's QCMobile API, for the
 * eld/Sentry marketing site's Safety Score Checker (which previously
 * generated entirely fake data client-side — see SafetyScoreChecker.tsx).
 * FMCSA_WEBKEY must stay server-side: it's free but tied to a login.gov
 * identity, so it never goes in eld's static bundle.
 *
 * Returns only what FMCSA actually returns: carrier identity/status from
 * /carriers/:dot, and per-BASIC percentiles + violation counts from
 * /carriers/:dot/basics. Never invents a score, dollar figure, or specific
 * violation — FMCSA's API doesn't return itemized violations or fines, only
 * percentiles and counts per BASIC category, so the frontend must not
 * present more than that as real.
 */
const fmcsaRateLimit = new Map<string, { count: number; windowStart: number }>();
const FMCSA_RATE_LIMIT_WINDOW_MS = 60_000;
const FMCSA_RATE_LIMIT_MAX = 10;

function fmcsaRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = fmcsaRateLimit.get(ip);
  if (!entry || now - entry.windowStart > FMCSA_RATE_LIMIT_WINDOW_MS) {
    fmcsaRateLimit.set(ip, { count: 1, windowStart: now });
    return false;
  }
  entry.count += 1;
  return entry.count > FMCSA_RATE_LIMIT_MAX;
}

app.get("/api/fmcsa/carrier/:dotNumber", async (c) => {
  const webKey = process.env.FMCSA_WEBKEY;
  if (!webKey) {
    return c.json({ message: "FMCSA lookup is not configured yet" }, 503);
  }

  const dotNumber = c.req.param("dotNumber");
  if (!/^\d{5,8}$/.test(dotNumber)) {
    return c.json({ message: "Enter a valid USDOT number (5-8 digits)" }, 400);
  }

  const ip = c.req.header("x-forwarded-client-ip") || c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (fmcsaRateLimited(ip)) {
    return c.json({ message: "Too many lookups — try again in a minute" }, 429);
  }

  try {
    const base = "https://mobile.fmcsa.dot.gov/qc/services/carriers";
    const [carrierRes, basicsRes] = await Promise.all([
      fetch(`${base}/${dotNumber}?webKey=${encodeURIComponent(webKey)}`, { signal: AbortSignal.timeout(8000) }),
      fetch(`${base}/${dotNumber}/basics?webKey=${encodeURIComponent(webKey)}`, { signal: AbortSignal.timeout(8000) }),
    ]);

    if (carrierRes.status === 404) {
      return c.json({ message: "No carrier found for that USDOT number" }, 404);
    }
    if (!carrierRes.ok) {
      return c.json({ message: "FMCSA lookup failed" }, 502);
    }

    const carrierJson: any = await carrierRes.json();
    const carrier = carrierJson?.content?.carrier ?? carrierJson?.content ?? carrierJson;

    let basics: any[] = [];
    if (basicsRes.ok) {
      const basicsJson: any = await basicsRes.json();
      const rawBasics = basicsJson?.content ?? [];
      basics = (Array.isArray(rawBasics) ? rawBasics : []).map((b: any) => ({
        basicId: b.basicId ?? null,
        basicDesc: b.basicDesc ?? b.basicShortDesc ?? null,
        percentile: b.percentile ?? null,
        totalViolation: b.totalViolation ?? null,
        totalInspectionWithViolation: b.totalInspectionWithViolation ?? null,
        exceedsThreshold: b.rdDeficient === "Y" || b.rdsvDeficient === "Y" || b.svDeficient === "Y",
      }));
    }
    // basics endpoint failing (non-404) isn't fatal — show identity/status
    // with an empty basics list rather than failing the whole lookup.

    return c.json({
      dotNumber,
      legalName: carrier?.legalName ?? null,
      dbaName: carrier?.dbaName ?? null,
      allowToOperate: carrier?.allowToOperate ?? null,
      outOfService: carrier?.outOfService ?? null,
      statusCity: carrier?.phyCity ?? null,
      statusState: carrier?.phyState ?? null,
      basics,
      source: "FMCSA QCMobile API",
      retrievedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("FMCSA lookup error:", err);
    return c.json({ message: "FMCSA is unavailable right now — try again shortly" }, 502);
  }
});

/**
 * GET /api/admin/business/contacts/:id/visits — admin-only. The analytics
 * session history for the browser session that submitted this enquiry (if
 * any — manually-added contacts, and enquiries submitted before this column
 * existed, have none), plus the campaign tags from that session's first
 * recorded event. Lets the admin see what a specific lead actually browsed,
 * not just the form they filled in.
 */
app.get("/api/admin/business/contacts/:id/visits", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const id = parseInt(c.req.param("id"), 10);
  if (!Number.isFinite(id)) return c.json({ message: "Invalid id" }, 400);

  const contact = db.prepare(`SELECT session_id FROM business_contacts WHERE id = ?`).get(id) as { session_id: string | null } | undefined;
  if (!contact || !contact.session_id) {
    return c.json({ sessionId: null, firstVisit: null, events: [] });
  }

  const events = db.prepare(
    `SELECT event_type, path, referrer_domain, utm_source, utm_medium, utm_campaign, created_at
     FROM analytics_events
     WHERE session_id = ?
     ORDER BY created_at ASC
     LIMIT 200`
  ).all(contact.session_id) as any[];

  return c.json({
    sessionId: contact.session_id,
    firstVisit: events[0] ?? null,
    events,
  });
});

/** POST /api/match — score jobs against driver profile, save lead, return matches with AI reasons */
app.post("/api/match", async (c) => {
  const profile = await c.req.json().catch(() => ({}));

  // Fetch all active jobs (randomised so varied if DB is large)
  const rows = (db.prepare(
    "SELECT * FROM jobs WHERE status = 'active' ORDER BY RANDOM() LIMIT 300"
  ).all()) as any[];

  // Score + filter
  let scored = rows
    .map((row) => ({ job: parseRow("jobs", row), score: scoreJob(row, profile) }))
    .filter((m) => m.score >= 35)
    .sort((a, b) => b.score - a.score)
    .slice(0, 15);

  // Fallback: if very few results, lower threshold
  if (scored.length < 5) {
    scored = rows
      .map((row) => ({ job: parseRow("jobs", row), score: scoreJob(row, profile) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
  }

  // Generate AI match reasons
  const reasons = await generateMatchReasons(scored, profile);

  // Save lead to DB
  let leadId: number | null = null;
  try {
    const result = db.prepare(`
      INSERT INTO leads
        (full_name, email, phone, cdl_class, experience, endorsements,
         route_type, equipment, home_time, min_pay, states, matched_job_ids)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      profile.fullName ?? "",
      profile.email ?? "",
      profile.phone ?? "",
      profile.cdlClass ?? "A",
      profile.experience ?? "",
      JSON.stringify(profile.endorsements ?? []),
      profile.routeType ?? null,
      profile.equipment ?? null,
      profile.homeTime ?? null,
      profile.minPay ?? null,
      JSON.stringify(profile.states ?? []),
      JSON.stringify(scored.map((m) => m.job.id))
    );
    leadId = result.lastInsertRowid as number;
    // Push notification for new lead
    notifyAdmin(
      `🚛 New Lead: ${profile.fullName ?? "Driver"}`,
      `CDL-${profile.cdlClass ?? "A"} · ${profile.experience ?? "unknown exp"} · ${profile.phone ?? "no phone"}\n${scored.length} job matches`,
      "high",
      "truck,busts_in_silhouette",
    ).catch(() => {});
  } catch (e) {
    console.error("Failed to save lead:", e);
  }

  return c.json({
    matches: scored.map((m, i) => ({
      job: m.job,
      score: m.score,
      reason: reasons[i] ?? "",
    })),
    leadId,
    // Proves the browser that got these matches is the one finishing the
    // application, so nobody can mark another driver's lead as applied.
    leadToken: leadId ? signValue("lead", String(leadId)) : null,
  });
});

/** PATCH /api/leads/:id/apply — record which jobs the driver applied to + fire emails */
app.patch("/api/leads/:id/apply", async (c) => {
  const id = Number(c.req.param("id"));
  const body = await c.req.json().catch(() => ({})) as any;
  if (!id) return c.json({ message: "Invalid lead id" }, 400);
  if (!checkSignedValue("lead", String(id), body.leadToken)) return c.json({ message: "Forbidden" }, 403);
  const jobIds: number[] = Array.isArray(body.jobIds)
    ? body.jobIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 50)
    : [];

  // Fetch lead for email context
  const lead = db.prepare("SELECT * FROM leads WHERE id = ?").get(id) as any;

  db.prepare(
    `UPDATE leads SET applied_job_ids = ?, applied_at = ?, status = 'applied' WHERE id = ?`
  ).run(JSON.stringify(jobIds ?? []), new Date().toISOString(), id);

  // Fire emails in background (don't block the response)
  if (lead) {
    const appliedJobs = (jobIds as number[]).map((jid) =>
      db.prepare("SELECT * FROM jobs WHERE id = ?").get(jid) as any
    ).filter(Boolean);

    const states = (() => { try { return JSON.parse(lead.states ?? "[]"); } catch { return []; } })();

    // Push notification: lead applied
    notifyAdmin(
      `✅ Lead Applied: ${lead.full_name ?? "Driver"}`,
      `Applied to ${appliedJobs.length} job(s)\n📞 ${lead.phone ?? "no phone"} · ${lead.email ?? "no email"}\nCDL-${lead.cdl_class ?? "A"} · ${lead.experience ?? ""}`,
      "max",
      "truck,white_check_mark",
    ).catch(() => {});

    // Admin alert
    sendAdminLeadAlert({
      driverName: lead.full_name ?? "Unknown",
      driverEmail: lead.email ?? "",
      driverPhone: lead.phone ?? "",
      cdlClass: lead.cdl_class ?? "A",
      experience: lead.experience ?? "",
      routeType: lead.route_type ?? undefined,
      equipment: lead.equipment ?? undefined,
      homeTime: lead.home_time ?? undefined,
      states,
      matchedJobs: appliedJobs,
      leadId: id,
    }).catch(console.error);

    // Driver confirmation
    if (lead.email) {
      sendDriverConfirmation({
        driverName: lead.full_name ?? "Driver",
        driverEmail: lead.email,
        driverPhone: lead.phone ?? "",
        matchedJobs: appliedJobs,
      }).catch(console.error);
    }
  }

  return c.json({ ok: true });
});

// GET /api/jobs/meta — filter metadata (counts by category, employers, remote/office)
app.get("/api/jobs/meta", (c) => {
  const type = c.req.query("type"); // "driving" | "office" | undefined
  const typeClause =
    type === "driving" ? "AND COALESCE(category,'CDL Driving') = 'CDL Driving'" :
    type === "office"  ? "AND COALESCE(category,'CDL Driving') != 'CDL Driving'" :
    "";

  const categories = db.prepare(
    `SELECT COALESCE(category, 'CDL Driving') as name, COUNT(*) as count FROM jobs WHERE status='active' ${typeClause} GROUP BY name ORDER BY count DESC`
  ).all() as { name: string; count: number }[];

  const employers = (db.prepare(
    `SELECT company FROM jobs WHERE status='active' ${typeClause} AND company IS NOT NULL AND company != '' GROUP BY company ORDER BY COUNT(*) DESC LIMIT 100`
  ).all() as { company: string }[]).map(r => r.company);

  const locRow = db.prepare(`
    SELECT
      COUNT(CASE WHEN LOWER(COALESCE(location,'')) LIKE '%remote%' OR LOWER(COALESCE(description,'')) LIKE '%remote%' OR LOWER(COALESCE(description,'')) LIKE '%work from home%' THEN 1 END) as remote_count,
      COUNT(*) as total
    FROM jobs WHERE status='active' ${typeClause}
  `).get() as { remote_count: number; total: number };

  const location_types = [
    { name: "Remote", count: locRow.remote_count },
    { name: "Office", count: locRow.total - locRow.remote_count },
  ];

  return c.json({ categories, employers, location_types });
});

// Generic handlers answer 400 (not 500) when a request names an unknown column or join
app.onError((err, c) => {
  if (err instanceof BadRequest) return c.json({ message: err.message }, 400);
  console.error(err);
  return c.json({ message: "Server error" }, 500);
});

// GET /api/:table
app.get("/api/:table", (c) => {
  const table = c.req.param("table");
  if (!ALLOWED_TABLES.has(table)) return c.json({ message: "Not found" }, 404);

  const query = c.req.query() as Record<string, string>;
  let where = buildWhere(table, query);

  if (!isAdmin(c)) {
    if (OWNER_COLUMN[table]) {
      // Drivers only ever see their own saved jobs, applications and profile
      const denied = requireAuth(c); if (denied) return denied;
      where = andWhere(where, `${table}.${OWNER_COLUMN[table]} = ?`, (c as any).user.sub);
    } else if (PUBLIC_TABLES.has(table)) {
      // Unpublished blog drafts stay private
      if (table === "blog_posts") where = andWhere(where, "blog_posts.status = 'published'");
    } else {
      const denied = requireAdmin(c); if (denied) return denied;
    }
  }

  // Count-only request
  if (query.head === "true" || query.count === "exact") {
    const row = db.prepare(`SELECT COUNT(*) as count FROM ${table}${where.clause}`).get(...where.params) as any;
    return c.json({ count: row.count });
  }

  const { sql: selectSql, cols: joinAliases } = buildSelect(table, query);
  const order = buildOrder(table, query);
  const limit = toCount(query.limit);
  const offset = toCount(query.offset);
  const limitSql = limit !== null ? ` LIMIT ${limit}` : offset !== null ? " LIMIT -1" : "";
  const offsetSql = offset !== null ? ` OFFSET ${offset}` : "";

  const fullSql = selectSql + where.clause + order + limitSql + offsetSql;
  let rows = db.prepare(fullSql).all(...where.params) as Record<string, any>[];

  rows = rows.map((row) => parseRow(table, nestJoinCols(row, joinAliases)));

  return c.json(rows);
});

// POST /api/:table
app.post("/api/:table", async (c) => {
  const table = c.req.param("table");
  if (!ALLOWED_TABLES.has(table)) return c.json({ message: "Not found" }, 404);
  const denied = requireAuth(c); if (denied) return denied;

  const ownerRule = OWNER_WRITES[table];
  if (!isAdmin(c) && !ownerRule) return c.json({ message: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => null);
  if (!body) return c.json({ message: "Invalid JSON" }, 400);

  const rawRows = Array.isArray(body) ? body : [body];
  const rows = rawRows.map((raw) => {
    if (!raw || typeof raw !== "object") throw new BadRequest("Invalid row");
    let row: Record<string, any> = stringifyRow(table, raw);
    if (!isAdmin(c)) {
      // Drivers may only set the allowed fields, and the row is always theirs
      row = Object.fromEntries(Object.entries(row).filter(([k]) => ownerRule.insertColumns.includes(k)));
      row[OWNER_COLUMN[table]] = (c as any).user.sub;
    }
    // Remove undefined / null id for autoincrement tables
    if ("id" in row && (row.id === undefined || row.id === null)) delete row.id;
    for (const col of Object.keys(row)) checkColumn(table, col);
    if (!Object.keys(row).length) throw new BadRequest("Empty body");
    return row;
  });

  const inserted: any[] = [];
  db.transaction(() => {
    for (const row of rows) {
      const cols = Object.keys(row);
      const placeholders = cols.map(() => "?").join(", ");
      const info = db.prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${placeholders})`)
        .run(...cols.map((col) => row[col]));
      if (table === "jobs") refreshDedupeKeys([info.lastInsertRowid]);
      const created = db.prepare(`SELECT * FROM ${table} WHERE rowid = ?`).get(info.lastInsertRowid) as any;
      inserted.push(parseRow(table, created));
    }
  })();

  return c.json(inserted, 201);
});

// PATCH /api/:table — admin only
app.patch("/api/:table", async (c) => {
  const table = c.req.param("table");
  if (!ALLOWED_TABLES.has(table)) return c.json({ message: "Not found" }, 404);
  const denied = requireAdmin(c); if (denied) return denied;

  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ message: "Invalid JSON" }, 400);

  const query = c.req.query() as Record<string, string>;
  const row = stringifyRow(table, body);
  delete row.id;
  // Add updated_at if column exists
  if (["jobs", "campaigns", "blog_posts"].includes(table)) row.updated_at = new Date().toISOString();

  const setCols = Object.keys(row).map((col) => checkColumn(table, col));
  if (!setCols.length) return c.json({ message: "Empty body" }, 400);

  const setClause = setCols.map((col) => `${col} = ?`).join(", ");
  const { clause, params } = buildWhere(table, query);
  if (!clause) return c.json({ message: "No filter provided — refusing blind update" }, 400);

  // Find the rows first so a change to the filtered column can't lose track of them
  const ids = (db.prepare(`SELECT ${table}.rowid AS rid FROM ${table}${clause}`).all(...params) as any[]).map((r) => r.rid);
  if (!ids.length) return c.json([]);
  const idList = ids.map(() => "?").join(",");

  db.transaction(() => {
    db.prepare(`UPDATE ${table} SET ${setClause} WHERE rowid IN (${idList})`).run(...setCols.map((col) => row[col]), ...ids);
    if (table === "jobs") refreshDedupeKeys(ids);
  })();

  const updated = db.prepare(`SELECT * FROM ${table} WHERE rowid IN (${idList})`).all(...ids) as any[];
  return c.json(updated.map((r) => parseRow(table, r)));
});

// DELETE /api/:table — admin, or a driver removing their own saved job
app.delete("/api/:table", (c) => {
  const table = c.req.param("table");
  if (!ALLOWED_TABLES.has(table)) return c.json({ message: "Not found" }, 404);
  const denied = requireAuth(c); if (denied) return denied;

  const query = c.req.query() as Record<string, string>;
  let where = buildWhere(table, query);
  if (!where.clause) return c.json({ message: "No filter — refusing blind delete" }, 400);

  if (!isAdmin(c)) {
    if (!OWNER_WRITES[table]?.canDelete) return c.json({ message: "Forbidden" }, 403);
    where = andWhere(where, `${table}.${OWNER_COLUMN[table]} = ?`, (c as any).user.sub);
  }

  db.prepare(`DELETE FROM ${table}${where.clause}`).run(...where.params);
  return c.json({ ok: true });
});

// ────────────────────────────────────────────────────────────────────────
// SCRAPER ENDPOINTS (admin only)
// ────────────────────────────────────────────────────────────────────────

// ────────────────────────────────────────────────────────────────────────
// ADZUNA API
// ────────────────────────────────────────────────────────────────────────

/** POST /api/admin/scrape/adzuna — fetch CDL jobs from Adzuna, optionally import */
app.post("/api/admin/scrape/adzuna", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const appId = process.env.ADZUNA_APP_ID;
  const appKey = process.env.ADZUNA_APP_KEY;
  if (!appId || !appKey) {
    return c.json({ message: "ADZUNA_APP_ID and ADZUNA_APP_KEY not set in .env" }, 500);
  }

  const { import: doImport = false } = await c.req.json().catch(() => ({}));

  try {
    const jobs = await fetchAdzunaJobs(appId, appKey);

    if (!doImport) {
      return c.json({ jobs, count: jobs.length });
    }

    const { inserted, updated } = upsertJobs(jobs);
    return c.json({ ok: true, total: jobs.length, inserted, updated });
  } catch (e: any) {
    return c.json({ message: e?.message ?? "Adzuna fetch failed" }, 500);
  }
});

/** POST /api/admin/scrape/indeed — fetch CDL jobs from Indeed RSS (free, no key) */
app.post("/api/admin/scrape/indeed", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const { import: doImport = false } = await c.req.json().catch(() => ({}));
  try {
    const jobs = await fetchIndeedJobs();
    if (!doImport) return c.json({ jobs, count: jobs.length });
    const { inserted, updated } = upsertJobs(jobs);
    return c.json({ ok: true, total: jobs.length, inserted, updated });
  } catch (e: any) {
    return c.json({ message: e?.message ?? "Indeed RSS fetch failed" }, 500);
  }
});

/** POST /api/admin/scrape/jsearch — fetch CDL jobs from JSearch (aggregates Indeed, LinkedIn, ZipRecruiter) */
app.post("/api/admin/scrape/jsearch", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const apiKey = process.env.RAPIDAPI_KEY;
  if (!apiKey) return c.json({ message: "RAPIDAPI_KEY not set in environment variables. Get a free key at rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch" }, 500);
  const { import: doImport = false } = await c.req.json().catch(() => ({}));
  try {
    const jobs = await fetchJSearchJobs(apiKey);
    if (!doImport) return c.json({ jobs, count: jobs.length });
    const { inserted, updated } = upsertJobs(jobs);
    return c.json({ ok: true, total: jobs.length, inserted, updated });
  } catch (e: any) {
    return c.json({ message: e?.message ?? "JSearch fetch failed" }, 500);
  }
});

/** POST /api/admin/scrape/jobicy — fetch CDL jobs from Jobicy (free, no key) */
app.post("/api/admin/scrape/jobicy", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const { import: doImport = false } = await c.req.json().catch(() => ({}));
  try {
    const jobs = await fetchJobicyJobs();
    if (!doImport) return c.json({ jobs, count: jobs.length });
    const { inserted, updated } = upsertJobs(jobs);
    return c.json({ ok: true, total: jobs.length, inserted, updated });
  } catch (e: any) {
    return c.json({ message: e?.message ?? "Jobicy fetch failed" }, 500);
  }
});

/** POST /api/admin/scrape/jobdatalake — fetch jobs from JobDataLake API */
app.post("/api/admin/scrape/jobdatalake", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const apiKey = process.env.JOBDATALAKE_API_KEY;
  if (!apiKey) return c.json({ message: "JOBDATALAKE_API_KEY not set in environment variables" }, 500);
  const { import: doImport = false } = await c.req.json().catch(() => ({}));
  try {
    const jobs = await fetchJobDataLakeJobs(apiKey);
    if (!doImport) return c.json({ jobs, count: jobs.length });
    const { inserted, updated } = upsertJobs(jobs);
    return c.json({ ok: true, total: jobs.length, inserted, updated });
  } catch (e: any) {
    return c.json({ message: e?.message ?? "JobDataLake fetch failed" }, 500);
  }
});

/** POST /api/admin/scrape/serpapi — fetch jobs from SerpApi Google Jobs */
app.post("/api/admin/scrape/serpapi", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const apiKey = process.env.SERPAPI_KEY;
  if (!apiKey) return c.json({ message: "SERPAPI_KEY not set in environment variables" }, 500);
  const { import: doImport = false } = await c.req.json().catch(() => ({}));
  try {
    const jobs = await fetchSerpApiJobs(apiKey);
    if (!doImport) return c.json({ jobs, count: jobs.length });
    const { inserted, updated } = upsertJobs(jobs);
    return c.json({ ok: true, total: jobs.length, inserted, updated });
  } catch (e: any) {
    return c.json({ message: e?.message ?? "SerpApi fetch failed" }, 500);
  }
});

/** POST /api/admin/scrape/usajobs — fetch federal CDL/driving jobs from USAJOBS */
app.post("/api/admin/scrape/usajobs", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const apiKey = process.env.USAJOBS_API_KEY;
  const userAgent = process.env.USAJOBS_USER_AGENT;
  if (!apiKey || !userAgent) {
    return c.json({ message: "USAJOBS_API_KEY and USAJOBS_USER_AGENT not set in .env" }, 500);
  }

  const { import: doImport = false } = await c.req.json().catch(() => ({}));

  try {
    const jobs = await fetchUSAJobsJobs(apiKey, userAgent);

    if (!doImport) {
      return c.json({ jobs, count: jobs.length });
    }

    const { inserted, updated } = upsertJobs(jobs);
    return c.json({ ok: true, total: jobs.length, inserted, updated });
  } catch (e: any) {
    return c.json({ message: e?.message ?? "USAJOBS fetch failed" }, 500);
  }
});

/** GET /api/admin/scrape/debug — raw single-query test for Adzuna, JSearch, Careerjet (no auth — dev only) */
app.get("/api/admin/scrape/debug", async (c) => {

  const results: Record<string, unknown> = {};

  // Adzuna
  try {
    const appId = process.env.ADZUNA_APP_ID;
    const appKey = process.env.ADZUNA_APP_KEY;
    if (appId && appKey) {
      const url = `https://api.adzuna.com/v1/api/jobs/us/search/1?app_id=${appId}&app_key=${appKey}&results_per_page=3&what=CDL+truck+driver&content-type=application/json`;
      const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const raw = await r.json();
      results.adzuna = { status: r.status, count: raw?.results?.length ?? 0, total: raw?.count, first: raw?.results?.[0]?.title ?? null, error: raw?.error ?? null };
    } else {
      results.adzuna = { error: "keys missing", ADZUNA_APP_ID_set: !!appId, ADZUNA_APP_KEY_set: !!appKey };
    }
  } catch (e: any) { results.adzuna = { error: e.message }; }

  // Jobicy (free, no key)
  try {
    const r = await fetch("https://jobicy.com/api/v2/remote-jobs?count=3&tag=truck+driver&geo=usa", {
      headers: { Accept: "application/json", "User-Agent": "TruckDriverJobs.co/1.0" },
      signal: AbortSignal.timeout(10_000),
    });
    const raw = await r.json();
    results.jobicy = { status: r.status, count: raw?.jobs?.length ?? 0, first: raw?.jobs?.[0]?.jobTitle ?? null };
  } catch (e: any) { results.jobicy = { error: e.message }; }

  // Careerjet
  try {
    const affId = process.env.CAREERJET_AFFID;
    if (affId) {
      const url = `http://public.api.careerjet.net/search?keywords=CDL+truck+driver&location=USA&affid=${affId}&user_ip=8.8.8.8&url=https://truckdriverjobs.co&user_agent=Mozilla/5.0&locale_code=en_US&pagesize=3`;
      const r = await fetch(url, { headers: { Referer: "https://truckdriverjobs.co/jobs" }, signal: AbortSignal.timeout(10_000) });
      const raw = await r.json();
      results.careerjet = { status: r.status, type: raw?.type, hits: raw?.hits, count: raw?.jobs?.length ?? 0, first: raw?.jobs?.[0]?.title ?? null, error: raw?.error ?? null };
    } else {
      results.careerjet = { error: "CAREERJET_AFFID missing" };
    }
  } catch (e: any) { results.careerjet = { error: e.message }; }

  return c.json(results);
});

/** POST /api/admin/scrape/careerjet — fetch CDL jobs from Careerjet, optionally import */
app.post("/api/admin/scrape/careerjet", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const affId = process.env.CAREERJET_AFFID;
  if (!affId) {
    return c.json({ message: "CAREERJET_AFFID not set in .env" }, 500);
  }

  const { import: doImport = false } = await c.req.json().catch(() => ({}));

  try {
    const jobs = await fetchCareerjetJobs(affId);
    if (!doImport) return c.json({ jobs, count: jobs.length });
    const { inserted, updated } = upsertJobs(jobs);
    return c.json({ ok: true, total: jobs.length, inserted, updated });
  } catch (e: any) {
    return c.json({ message: e?.message ?? "Careerjet fetch failed" }, 500);
  }
});

/** List all configured carriers + their last scrape stats */
app.get("/api/admin/scrapers", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const carriers = CARRIERS.map((carrier) => {
    const row = db.prepare(
      `SELECT COUNT(*) as count, MAX(scraped_at) as last_scraped
       FROM jobs WHERE source_carrier = ? AND is_aggregated = 1`
    ).get(carrier.name) as any;
    return {
      name: carrier.name,
      url: carrier.url,
      strategy: carrier.strategy,
      defaultEquipment: carrier.defaultEquipment,
      jobCount: row?.count ?? 0,
      lastScraped: row?.last_scraped ?? null,
    };
  });

  return c.json(carriers);
});

/** Scrape one or all carriers, return preview (does NOT import yet) */
app.post("/api/admin/scrape/preview", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const { carrier: carrierName } = await c.req.json().catch(() => ({}));

  const targets = carrierName
    ? CARRIERS.filter((cc) => cc.name === carrierName)
    : CARRIERS;

  if (!targets.length) return c.json({ message: "Carrier not found" }, 404);

  // Run scrapes in parallel (cap at 5 concurrent)
  const results = await Promise.all(targets.map((cc) => scrapeCarrier(cc)));
  return c.json(results);
});

/** Import scraped jobs into the database */
app.post("/api/admin/scrape/import", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const { jobs: incomingJobs } = await c.req.json().catch(() => ({ jobs: [] }));

  if (!Array.isArray(incomingJobs) || !incomingJobs.length) {
    return c.json({ message: "No jobs provided" }, 400);
  }

  const { inserted, updated } = upsertJobs(incomingJobs);
  return c.json({ ok: true, inserted, updated, total: inserted + updated });
});

/** DELETE /api/admin/jobs/all — wipe every job row (admin only) */
app.delete("/api/admin/jobs/all", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const info = db.prepare("DELETE FROM jobs").run();
  return c.json({ ok: true, deleted: info.changes });
});

/** Delete all aggregated jobs for a specific carrier */
app.delete("/api/admin/scrape/carrier", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const { carrier } = await c.req.json().catch(() => ({}));
  if (!carrier) return c.json({ message: "carrier required" }, 400);
  const info = db.prepare(`DELETE FROM jobs WHERE source_carrier = ? AND is_aggregated = 1`).run(carrier);
  return c.json({ ok: true, deleted: info.changes });
});

/**
 * POST /api/admin/scrape/carriers/auto
 * Scrape all configured carriers in background, auto-import every job found.
 * Returns immediately with 202; check server logs for progress.
 */
app.post("/api/admin/scrape/carriers/auto", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const startTime = Date.now();
  let totalInserted = 0;
  let totalUpdated = 0;
  let succeeded = 0;
  let failed = 0;

  // Run in background — don't block the HTTP response
  (async () => {
    console.log(`[Carriers/Auto] Starting scrape of ${CARRIERS.length} carriers…`);
    // Process in batches of 5 to avoid overwhelming target servers
    for (let i = 0; i < CARRIERS.length; i += 5) {
      const batch = CARRIERS.slice(i, i + 5);
      const results = await Promise.allSettled(batch.map((cc) => scrapeCarrier(cc)));
      for (const r of results) {
        if (r.status === "fulfilled" && r.value.jobs?.length) {
          const { inserted, updated } = upsertJobs(r.value.jobs);
          totalInserted += inserted;
          totalUpdated += updated;
          succeeded++;
          console.log(`[Carriers/Auto] ${r.value.carrier}: +${inserted} new, ${updated} updated`);
        } else {
          failed++;
          if (r.status === "rejected") console.warn(`[Carriers/Auto] batch error:`, r.reason);
        }
      }
      // Brief pause between batches to be polite to carrier servers
      if (i + 5 < CARRIERS.length) await new Promise((res) => setTimeout(res, 2000));
    }
    const elapsed = Math.round((Date.now() - startTime) / 1000);
    console.log(
      `[Carriers/Auto] Done in ${elapsed}s — ${succeeded} carriers OK, ${failed} failed — ` +
      `${totalInserted} new jobs, ${totalUpdated} updated`
    );
  })();

  return c.json({ ok: true, message: `Scraping ${CARRIERS.length} carriers in background. Check server logs.` }, 202);
});

/**
 * POST /api/admin/scrape/all
 * Run all API scrapers (Jobicy + Indeed + JSearch + Adzuna + USAJOBS + Careerjet) synchronously.
 * Returns a per-source summary. Carrier scraping is separate (use /carriers/auto).
 */
app.post("/api/admin/scrape/all", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;

  const summary: Record<string, { inserted: number; updated: number; total: number; skipped?: number; error?: string }> = {};

  // Jobicy — always free, no key
  try {
    const jobs = await fetchJobicyJobs();
    const r = upsertJobs(jobs);
    summary.jobicy = { total: jobs.length, ...r };
  } catch (e: any) {
    summary.jobicy = { total: 0, inserted: 0, updated: 0, error: e.message };
  }

  // Indeed RSS — free but blocked on VPS datacenter IPs
  try {
    const jobs = await fetchIndeedJobs();
    const r = upsertJobs(jobs);
    summary.indeed = { total: jobs.length, ...r };
  } catch (e: any) {
    summary.indeed = { total: 0, inserted: 0, updated: 0, error: e.message };
  }

  // JSearch (needs RAPIDAPI_KEY)
  const rapidApiKey = process.env.RAPIDAPI_KEY;
  if (rapidApiKey) {
    try {
      const jobs = await fetchJSearchJobs(rapidApiKey);
      const r = upsertJobs(jobs);
      summary.jsearch = { total: jobs.length, ...r };
    } catch (e: any) {
      summary.jsearch = { total: 0, inserted: 0, updated: 0, error: e.message };
    }
  } else {
    summary.jsearch = { total: 0, inserted: 0, updated: 0, error: "RAPIDAPI_KEY not set" };
  }

  // Adzuna (needs keys)
  const adzunaId = process.env.ADZUNA_APP_ID;
  const adzunaKey = process.env.ADZUNA_APP_KEY;
  if (adzunaId && adzunaKey) {
    try {
      const jobs = await fetchAdzunaJobs(adzunaId, adzunaKey);
      const r = upsertJobs(jobs);
      summary.adzuna = { total: jobs.length, ...r };
    } catch (e: any) {
      summary.adzuna = { total: 0, inserted: 0, updated: 0, error: e.message };
    }
  } else {
    summary.adzuna = { total: 0, inserted: 0, updated: 0, error: "ADZUNA keys not set" };
  }

  // USAJOBS (needs key)
  const usaKey = process.env.USAJOBS_API_KEY;
  const usaAgent = process.env.USAJOBS_USER_AGENT;
  if (usaKey && usaAgent) {
    try {
      const jobs = await fetchUSAJobsJobs(usaKey, usaAgent);
      const r = upsertJobs(jobs);
      summary.usajobs = { total: jobs.length, ...r };
    } catch (e: any) {
      summary.usajobs = { total: 0, inserted: 0, updated: 0, error: e.message };
    }
  } else {
    summary.usajobs = { total: 0, inserted: 0, updated: 0, error: "USAJOBS keys not set" };
  }

  // Careerjet (needs affiliate ID)
  const careerjetId = process.env.CAREERJET_AFFID;
  if (careerjetId) {
    try {
      const jobs = await fetchCareerjetJobs(careerjetId);
      const r = upsertJobs(jobs);
      summary.careerjet = { total: jobs.length, ...r };
    } catch (e: any) {
      summary.careerjet = { total: 0, inserted: 0, updated: 0, error: e.message };
    }
  } else {
    summary.careerjet = { total: 0, inserted: 0, updated: 0, error: "CAREERJET_AFFID not set" };
  }

  // JobDataLake (needs JOBDATALAKE_API_KEY)
  const jdlKey = process.env.JOBDATALAKE_API_KEY;
  if (jdlKey) {
    try {
      const jobs = await fetchJobDataLakeJobs(jdlKey);
      const r = upsertJobs(jobs);
      summary.jobdatalake = { total: jobs.length, ...r };
    } catch (e: any) {
      summary.jobdatalake = { total: 0, inserted: 0, updated: 0, error: e.message };
    }
  } else {
    summary.jobdatalake = { total: 0, inserted: 0, updated: 0, error: "JOBDATALAKE_API_KEY not set" };
  }

  // SerpApi Google Jobs (needs SERPAPI_KEY)
  const serpKey = process.env.SERPAPI_KEY;
  if (serpKey) {
    try {
      const jobs = await fetchSerpApiJobs(serpKey);
      const r = upsertJobs(jobs);
      summary.serpapi = { total: jobs.length, ...r };
    } catch (e: any) {
      summary.serpapi = { total: 0, inserted: 0, updated: 0, error: e.message };
    }
  } else {
    summary.serpapi = { total: 0, inserted: 0, updated: 0, error: "SERPAPI_KEY not set" };
  }

  const totalNew = Object.values(summary).reduce((s, v) => s + v.inserted, 0);
  const totalUpd = Object.values(summary).reduce((s, v) => s + v.updated, 0);

  return c.json({ ok: true, summary, totalInserted: totalNew, totalUpdated: totalUpd });
});

// ────────────────────────────────────────────────────────────────────────
// AI MATCHING (public — no auth required)
// ────────────────────────────────────────────────────────────────────────

function scoreJob(job: any, profile: any): number {
  let pts = 0;

  // Equipment match (30 pts)
  if (!profile.equipment) {
    pts += 18;
  } else {
    const eq = (profile.equipment ?? "").toLowerCase();
    const jobEq = (job.equipment ?? "").toLowerCase();
    if (jobEq === eq) pts += 30;
    else if (jobEq.split(" ")[0] === eq.split(" ")[0]) pts += 18;
    else pts += 5;
  }

  // Route type match (25 pts)
  if (!profile.routeType) {
    pts += 12;
  } else {
    const rt = (profile.routeType ?? "").toLowerCase();
    const jobRt = (job.route_type ?? "").toLowerCase();
    if (jobRt === rt) pts += 25;
    else pts += 3;
  }

  // State match (25 pts)
  if (!profile.states?.length) {
    pts += 15; // open to anywhere
  } else if (job.state && profile.states.includes(job.state)) {
    pts += 25;
  } else {
    pts += 0;
  }

  // Pay match (10 pts)
  if (!profile.minPay) {
    pts += 6;
  } else {
    const jobPayStr = (job.pay_rate ?? "").replace(/[^\d.]/g, "");
    const jobPay = parseFloat(jobPayStr);
    const minPay = parseFloat(String(profile.minPay));
    if (!isNaN(jobPay) && !isNaN(minPay)) {
      if (jobPay >= minPay) pts += 10;
      else if (jobPay >= minPay * 0.9) pts += 5;
    } else {
      pts += 6; // unknown = neutral
    }
  }

  // Base points (10 pts — every job in pool gets this)
  pts += 10;

  return Math.min(pts, 100);
}

function templateReason(job: any, profile: any): string {
  const parts: string[] = [];
  const eq = (job.equipment ?? "").toLowerCase();
  const rt = (job.route_type ?? "").toLowerCase();
  const profileEq = (profile.equipment ?? "").toLowerCase();
  const profileRt = (profile.routeType ?? "").toLowerCase();

  if (profileEq && eq.includes(profileEq)) parts.push(`${job.equipment} matches your equipment`);
  if (profileRt && rt.includes(profileRt)) parts.push(`${job.route_type} route fits your preference`);
  if (profile.states?.length && job.state && profile.states.includes(job.state))
    parts.push(`located in ${job.state}, one of your target states`);
  if (job.pay_rate) parts.push(`pays ${job.pay_rate}`);
  if (job.home_time) parts.push(`${job.home_time} home time`);

  if (parts.length === 0) return `${job.company} is hiring ${job.route_type ?? "OTR"} drivers now`;
  return parts.slice(0, 2).join(" · ") + ".";
}

async function generateMatchReasons(matches: any[], profile: any): Promise<string[]> {
  const templates = matches.map((m: any) => templateReason(m.job, profile));
  if (!process.env.DEEPSEEK_API_KEY) return templates;

  const profileStr = [
    `CDL Class ${profile.cdlClass ?? "A"}`,
    profile.experience,
    profile.equipment ? `prefers ${profile.equipment}` : null,
    profile.routeType ? `wants ${profile.routeType} routes` : null,
    profile.homeTime ? `needs ${profile.homeTime.toLowerCase()}` : null,
    profile.minPay ? `minimum $${profile.minPay}/mile` : null,
    profile.states?.length ? `willing to work in ${profile.states.slice(0, 4).join(", ")}` : null,
  ].filter(Boolean).join(", ");

  const jobList = matches.slice(0, 12).map((m: any, i: number) =>
    `${i + 1}. ${m.job.title ?? m.job.title} at ${m.job.company} — ${m.job.location}${m.job.equipment ? `, ${m.job.equipment}` : ""}${m.job.route_type ? `, ${m.job.route_type}` : ""}${m.job.pay_rate ? `, ${m.job.pay_rate}` : ""}`
  ).join("\n");

  try {
    const text = await callDeepSeek([
      { role: "user", content: `Driver profile: ${profileStr}\n\nJobs to explain:\n${jobList}\n\nWrite one short sentence (max 12 words) per job explaining why it matches this driver. Be specific to their profile. Output only the numbered sentences, nothing else.` },
    ], 600);
    const lines = text
      .split("\n")
      .filter((l: string) => /^\d+\./.test(l.trim()))
      .map((l: string) => l.replace(/^\d+\.\s*/, "").trim());
    return lines.length >= matches.length ? lines : templates;
  } catch {
    return templates;
  }
}

// ── Admin: User Management ───────────────────────────────────────────────────

/** GET /api/admin/users — list all registered users with their role */
app.get("/api/admin/users", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const rows = db.prepare(`
    SELECT u.id, u.email, u.created_at,
           p.full_name, p.phone, p.is_admin, p.has_cdl,
           p.cdl_state, p.experience, p.driver_type,
           p.preferred_route, p.preferred_equipment
    FROM users u
    LEFT JOIN profiles p ON p.id = u.id
    ORDER BY u.created_at DESC
    LIMIT 500
  `).all() as any[];
  return c.json(rows.map((r) => ({
    ...r,
    is_admin: r.is_admin === 1 || r.is_admin === true,
    has_cdl: r.has_cdl === 1 || r.has_cdl === true,
  })));
});

/** POST /api/admin/users — create a user manually */
app.post("/api/admin/users", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const body = await c.req.json().catch(() => null);
  if (!body?.email || !body?.password) return c.json({ message: "email and password required" }, 400);

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(body.email.toLowerCase().trim());
  if (existing) return c.json({ message: "Email already registered" }, 409);

  const id = randomUUID();
  const password_hash = await bcrypt.hash(body.password, 10);
  db.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)").run(id, body.email.toLowerCase().trim(), password_hash);
  db.prepare(`
    INSERT INTO profiles (id, is_admin, has_cdl, full_name, phone, driver_type)
    VALUES (?, ?, 1, ?, ?, 'company_driver')
  `).run(id, body.is_admin ? 1 : 0, body.full_name ?? null, body.phone ?? null);

  return c.json({ ok: true, id, email: body.email.toLowerCase() });
});

/** PATCH /api/admin/users/:id/role — update a user's admin status */
app.patch("/api/admin/users/:id/role", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const userId = c.req.param("id");
  const body = c.req.json() as any;
  return body.then((b: any) => {
    const isAdmin = b.is_admin ? 1 : 0;
    db.prepare("UPDATE profiles SET is_admin = ?, updated_at = datetime('now') WHERE id = ?").run(isAdmin, userId);
    return c.json({ ok: true });
  });
});

/** DELETE /api/admin/users/:id — delete a user account */
app.delete("/api/admin/users/:id", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const userId = c.req.param("id");
  // Don't allow deleting yourself
  const token = extractToken(c.req.header("authorization"));
  const payload = token ? verifyToken(token) : null;
  if (payload?.sub === userId) return c.json({ message: "Cannot delete your own account" }, 400);
  db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  return c.json({ ok: true });
});

/** GET /api/admin/leads — list all leads (admin only) */
app.get("/api/admin/leads", (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const rows = (db.prepare(
    "SELECT * FROM leads ORDER BY created_at DESC LIMIT 500"
  ).all()) as any[];
  return c.json(
    rows.map((l) => ({
      ...l,
      endorsements: JSON.parse(l.endorsements ?? "[]"),
      states: JSON.parse(l.states ?? "[]"),
      matched_job_ids: JSON.parse(l.matched_job_ids ?? "[]"),
      applied_job_ids: JSON.parse(l.applied_job_ids ?? "[]"),
    }))
  );
});

/** PATCH /api/admin/leads/:id/status — update lead status (admin only) */
app.patch("/api/admin/leads/:id/status", async (c) => {
  const denied = requireAdmin(c); if (denied) return denied;
  const id = Number(c.req.param("id"));
  const { status } = await c.req.json().catch(() => ({}));
  if (!id || !status) return c.json({ message: "id and status required" }, 400);
  db.prepare("UPDATE leads SET status = ? WHERE id = ?").run(status, id);
  return c.json({ ok: true });
});


// ── Dynamic Sitemap ──────────────────────────────────────────────────────
app.get("/sitemap.xml", (c) => {
  const DOMAIN = "https://truckdriverjobs.co";
  const today = new Date().toISOString().split("T")[0];

  const staticPages = [
    { loc: `${DOMAIN}/`, priority: "1.0", changefreq: "daily" },
    { loc: `${DOMAIN}/jobs`, priority: "0.9", changefreq: "hourly" },
    { loc: `${DOMAIN}/for-fleets`, priority: "0.8", changefreq: "monthly" },
    { loc: `${DOMAIN}/match`, priority: "0.8", changefreq: "monthly" },
    { loc: `${DOMAIN}/blog`, priority: "0.7", changefreq: "weekly" },
    { loc: `${DOMAIN}/privacy`, priority: "0.3", changefreq: "yearly" },
    // Programmatic SEO — route type pages (highest search intent)
    { loc: `${DOMAIN}/cdl-jobs/otr`,       priority: "0.9", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/regional`,  priority: "0.9", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/local`,     priority: "0.9", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/dedicated`, priority: "0.9", changefreq: "daily" },
    // Programmatic SEO — equipment pages
    { loc: `${DOMAIN}/cdl-jobs/dry-van`,   priority: "0.85", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/flatbed`,   priority: "0.85", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/reefer`,    priority: "0.85", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/tanker`,    priority: "0.85", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/step-deck`, priority: "0.85", changefreq: "daily" },
    // Programmatic SEO — state pages (original 19)
    { loc: `${DOMAIN}/cdl-jobs/texas`,          priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/florida`,         priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/georgia`,         priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/illinois`,        priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/pennsylvania`,    priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/ohio`,            priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/mississippi`,     priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/indiana`,         priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/north-carolina`,  priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/alabama`,         priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/virginia`,        priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/california`,      priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/tennessee`,       priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/south-carolina`,  priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/new-jersey`,      priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/wisconsin`,       priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/new-york`,        priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/maryland`,        priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/louisiana`,       priority: "0.8", changefreq: "daily" },
    // Programmatic SEO — state pages (new: 15 additional states)
    { loc: `${DOMAIN}/cdl-jobs/michigan`,    priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/missouri`,    priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/arizona`,     priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/colorado`,    priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/minnesota`,   priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/kentucky`,    priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/iowa`,        priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/kansas`,      priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/arkansas`,    priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/oklahoma`,    priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/nevada`,      priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/washington`,  priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/utah`,        priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/nebraska`,    priority: "0.8", changefreq: "daily" },
    { loc: `${DOMAIN}/cdl-jobs/oregon`,      priority: "0.8", changefreq: "daily" },
  ];

  // Only index jobs that have a real description (≥200 chars) AND were posted in the last 30 days.
  // Thin or stale listings dilute crawl budget and trigger "Crawled - currently not indexed".
  const cutoffDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const jobs = db.prepare(
    `SELECT id, title, company, updated_at, created_at FROM jobs
     WHERE status = 'active'
       AND LENGTH(COALESCE(description, '')) >= 200
       AND datetime(COALESCE(scraped_at, updated_at, created_at)) >= datetime(?)
     ORDER BY created_at DESC
     LIMIT 2000`
  ).all(cutoffDate) as { id: number; title: string; company: string; updated_at: string | null; created_at: string }[];

  // truckdriverjobs.co's sitemap, so only its own posts — a Sentry/ELD post
  // must never show up here (and vice versa on fleetsentry.co's own sitemap).
  const posts = db.prepare(
    "SELECT slug, updated_at, published_at FROM blog_posts WHERE status = 'published' AND site = 'tdj' ORDER BY published_at DESC"
  ).all() as { slug: string; updated_at: string | null; published_at: string }[];

  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // SQLite stores dates as "YYYY-MM-DD HH:MM:SS" (space) or ISO "YYYY-MM-DDT..." (T).
  // Split on either separator and validate to avoid Google Search Console "Invalid date" errors.
  const toSitemapDate = (val: string | null | undefined): string => {
    if (!val) return today;
    const trimmed = val.trim();
    if (!trimmed) return today;
    // Try extracting YYYY-MM-DD via string split (handles SQLite + ISO formats)
    const d = trimmed.split("T")[0].split(" ")[0].trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    // Fallback: let JS Date parse anything else (un-padded, locale strings, etc.)
    try {
      const parsed = new Date(trimmed);
      if (!isNaN(parsed.getTime())) return parsed.toISOString().split("T")[0];
    } catch {}
    return today;
  };

  const urlTag = (loc: string, lastmod: string, priority: string, changefreq: string) =>
    `  <url>\n    <loc>${esc(loc)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;

  const staticUrls = staticPages.map((p) => urlTag(p.loc, today, p.priority, p.changefreq));
  const jobUrls = jobs.map((j) => urlTag(`${DOMAIN}/jobs/${toJobSlug(j.id, j.title ?? "", j.company ?? "")}`, toSitemapDate(j.updated_at ?? j.created_at), "0.8", "weekly"));
  const blogUrls = posts.map((p) => urlTag(`${DOMAIN}/blog/${p.slug}`, toSitemapDate(p.updated_at ?? p.published_at), "0.6", "monthly"));

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...staticUrls,
    ...jobUrls,
    ...blogUrls,
    "</urlset>",
  ].join("\n");

  return c.text(xml, 200, { "Content-Type": "application/xml; charset=utf-8" });
});

// upsertJobs() lives in server/jobStore.ts: one duplicate rule and one update rule for every source.

// ────────────────────────────────────────────────────────────────────────
// Nightly auto-scrape schedule (UTC — roughly 12 AM–5 AM EST)
//
//  04:00 — Carriers      (all 39 carrier websites, schema-org JSON-LD, free)
//  06:00 — Jobicy        (free, no key)
//  06:30 — Indeed RSS    (free, no key — blocked on VPS datacenter IPs)
//  07:00 — JSearch       (aggregates Indeed + LinkedIn + ZipRecruiter + Glassdoor)
//  07:30 — Adzuna        (requires ADZUNA_APP_ID + ADZUNA_APP_KEY)
//  08:00 — USAJOBS       (requires USAJOBS_API_KEY + USAJOBS_USER_AGENT)
//  08:30 — Careerjet     (requires CAREERJET_AFFID)
//
// Env vars — add to .env on Hostinger VPS:
//   RAPIDAPI_KEY  — get at rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch
//   ADZUNA_APP_ID / ADZUNA_APP_KEY — free at developer.adzuna.com
//   USAJOBS_API_KEY / USAJOBS_USER_AGENT — free at usajobs.gov/api/
//   CAREERJET_AFFID — affiliate ID from careerjet.com
// ────────────────────────────────────────────────────────────────────────

registerScheduledTask({
  name: "Carrier nightly scrape",
  hourUTC: 4,
  minuteUTC: 0,
  fn: async () => {
    console.log(`[Auto/Carriers] Starting scrape of ${CARRIERS.length} carriers…`);
    let inserted = 0, updated = 0, succeeded = 0;
    for (let i = 0; i < CARRIERS.length; i += 5) {
      const batch = CARRIERS.slice(i, i + 5);
      const results = await Promise.allSettled(batch.map((cc) => scrapeCarrier(cc)));
      for (const r of results) {
        if (r.status === "fulfilled" && r.value.jobs?.length) {
          const counts = upsertJobs(r.value.jobs);
          inserted += counts.inserted;
          updated += counts.updated;
          succeeded++;
        }
      }
      if (i + 5 < CARRIERS.length) await new Promise((res) => setTimeout(res, 2000));
    }
    console.log(`[Auto/Carriers] ${succeeded}/${CARRIERS.length} carriers — ${inserted} new, ${updated} updated`);
  },
});

registerScheduledTask({
  name: "Jobicy nightly import",
  hourUTC: 6,
  minuteUTC: 0,
  fn: async () => {
    try {
      const jobs = await fetchJobicyJobs();
      const { inserted, updated } = upsertJobs(jobs);
      console.log(`[Auto/Jobicy] ${jobs.length} fetched — ${inserted} new, ${updated} updated`);
    } catch (e) { console.warn("[Auto/Jobicy] Failed:", e); }
  },
});

registerScheduledTask({
  name: "Indeed RSS nightly import",
  hourUTC: 6,
  minuteUTC: 30,
  fn: async () => {
    try {
      const jobs = await fetchIndeedJobs();
      const { inserted, updated } = upsertJobs(jobs);
      console.log(`[Auto/Indeed] ${jobs.length} fetched — ${inserted} new, ${updated} updated`);
    } catch (e) { console.warn("[Auto/Indeed] Failed:", e); }
  },
});

registerScheduledTask({
  name: "JSearch nightly import",
  hourUTC: 7,
  minuteUTC: 0,
  fn: async () => {
    const apiKey = process.env.RAPIDAPI_KEY;
    if (!apiKey) { console.warn("[Auto] RAPIDAPI_KEY missing — skipping"); return; }
    try {
      const jobs = await fetchJSearchJobs(apiKey);
      const { inserted, updated } = upsertJobs(jobs);
      console.log(`[Auto/JSearch] ${jobs.length} fetched — ${inserted} new, ${updated} updated`);
    } catch (e) { console.warn("[Auto/JSearch] Failed:", e); }
  },
});

registerScheduledTask({
  name: "Adzuna nightly import",
  hourUTC: 7,
  minuteUTC: 30,
  fn: async () => {
    const appId = process.env.ADZUNA_APP_ID;
    const appKey = process.env.ADZUNA_APP_KEY;
    if (!appId || !appKey) { console.warn("[Auto] Adzuna keys missing — skipping"); return; }
    try {
      const jobs = await fetchAdzunaJobs(appId, appKey);
      const { inserted, updated } = upsertJobs(jobs);
      console.log(`[Auto/Adzuna] ${jobs.length} fetched — ${inserted} new, ${updated} updated`);
    } catch (e) { console.warn("[Auto/Adzuna] Failed:", e); }
  },
});

registerScheduledTask({
  name: "USAJOBS nightly import",
  hourUTC: 8,
  minuteUTC: 0,
  fn: async () => {
    const apiKey = process.env.USAJOBS_API_KEY;
    const userAgent = process.env.USAJOBS_USER_AGENT;
    if (!apiKey || !userAgent) { console.warn("[Auto] USAJOBS keys missing — skipping"); return; }
    try {
      const jobs = await fetchUSAJobsJobs(apiKey, userAgent);
      const { inserted, updated } = upsertJobs(jobs);
      console.log(`[Auto/USAJOBS] ${jobs.length} fetched — ${inserted} new, ${updated} updated`);
    } catch (e) { console.warn("[Auto/USAJOBS] Failed:", e); }
  },
});

registerScheduledTask({
  name: "Careerjet nightly import",
  hourUTC: 8,
  minuteUTC: 30,
  fn: async () => {
    const affId = process.env.CAREERJET_AFFID;
    if (!affId) { console.warn("[Auto] CAREERJET_AFFID missing — skipping"); return; }
    try {
      const jobs = await fetchCareerjetJobs(affId);
      const { inserted, updated } = upsertJobs(jobs);
      console.log(`[Auto/Careerjet] ${jobs.length} fetched — ${inserted} new, ${updated} updated`);
    } catch (e) { console.warn("[Auto/Careerjet] Failed:", e); }
  },
});

// ── Daily new-jobs digest — 10:00 UTC (6 AM EST / 3 AM PST) ─────────────
// Runs AFTER all nightly imports have finished (last one at 08:30 UTC)
registerScheduledTask({
  name: "Daily new-jobs digest",
  hourUTC: 10,
  minuteUTC: 0,
  fn: async () => {
    // Jobs added in the last 24 hours
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const newJobs = db.prepare(
      "SELECT * FROM jobs WHERE status = 'active' AND created_at >= ? ORDER BY created_at DESC LIMIT 50"
    ).all(since) as any[];

    if (newJobs.length === 0) {
      console.log("[Digest] No new jobs in last 24h — skipping");
      return;
    }

    const totalJobs = (db.prepare("SELECT COUNT(*) as n FROM jobs WHERE status = 'active'").get() as any).n;

    // Collect all unique emails: leads + registered users
    const leadEmails = (db.prepare(
      "SELECT full_name, email FROM leads WHERE email IS NOT NULL AND email != '' GROUP BY email"
    ).all() as any[]);

    const userEmails = (db.prepare(
      "SELECT name, email FROM users WHERE email IS NOT NULL AND email != '' GROUP BY email"
    ).all() as any[]);

    // Merge, deduplicate by email
    const seen = new Set<string>();
    const recipients: Array<{ name?: string; email: string }> = [];
    for (const r of [...leadEmails, ...userEmails]) {
      const e = (r.email as string).toLowerCase().trim();
      if (!seen.has(e)) { seen.add(e); recipients.push({ name: r.full_name ?? r.name, email: e }); }
    }

    console.log(`[Digest] Sending ${newJobs.length} new jobs to ${recipients.length} recipients`);

    // Send in batches of 10 to avoid rate limits
    let sent = 0;
    for (let i = 0; i < recipients.length; i += 10) {
      const batch = recipients.slice(i, i + 10);
      await Promise.allSettled(batch.map((r) =>
        sendDailyDigest({
          recipientEmail: r.email,
          recipientName: r.name,
          newJobs,
          totalJobs,
        })
      ));
      sent += batch.length;
      if (i + 10 < recipients.length) await new Promise((res) => setTimeout(res, 1000));
    }
    console.log(`[Digest] Done — ${sent} emails sent`);
  },
});

// ── Job expiry — runs at 09:00 UTC, after all scrapers finish ────────────────
// Marks aggregated jobs inactive once no scraper has seen them for 14 days
// (see expireStaleJobs). Jobs you set to paused or filled are never touched.
registerScheduledTask({
  name: "Job expiry cleanup",
  hourUTC: 9,
  minuteUTC: 0,
  fn: async () => {
    const { expired, skippedReason } = expireStaleJobs();
    if (skippedReason) console.warn(`[Expiry] Skipped: ${skippedReason}`);
    else console.log(`[Expiry] Marked ${expired} stale aggregated jobs as inactive`);
  },
});

// ────────────────────────────────────────────────────────────────────────
// JOB ALERTS
// POST /api/job-alerts/subscribe  — subscribe (unauthenticated)
// DELETE /api/job-alerts/unsubscribe?email=X&token=X — unsubscribe
// Nightly matching runs at 09:30 UTC
// ────────────────────────────────────────────────────────────────────────

app.post("/api/job-alerts/subscribe", async (c) => {
  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ message: "Invalid JSON" }, 400); }

  const email = (body.email ?? "").toLowerCase().trim();
  if (!email || !email.includes("@")) return c.json({ message: "Valid email required" }, 400);

  const route_type   = body.route_type   ?? null;
  const equipment    = body.equipment    ?? null;
  const state        = body.state        ?? null;
  const home_time    = body.home_time    ?? null;
  const min_pay      = body.min_pay      ?? null;

  try {
    db.prepare(`
      INSERT INTO job_alerts (email, route_type, equipment, state, home_time, min_pay)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(email, route_type, equipment, state) DO UPDATE SET
        home_time = excluded.home_time,
        min_pay   = excluded.min_pay
    `).run(email, route_type, equipment, state, home_time, min_pay);
    return c.json({ ok: true, message: "Subscribed! You'll get job alerts matching your preferences." });
  } catch (e: any) {
    return c.json({ message: e.message ?? "Failed to subscribe" }, 500);
  }
});

// The link in alert emails is a plain GET, so serve both. Either way the
// signed token must match the email, so nobody can unsubscribe someone else.
function unsubscribeAlerts(c: any) {
  const email = (c.req.query("email") ?? "").toLowerCase().trim();
  if (!email) return { status: 400 as const, message: "email required" };
  if (!checkSignedValue("unsub", email, c.req.query("token"))) return { status: 403 as const, message: "This unsubscribe link is not valid." };
  db.prepare("DELETE FROM job_alerts WHERE email = ?").run(email);
  return { status: 200 as const, message: "You're unsubscribed from TruckDriverJobs.co job alerts." };
}

app.delete("/api/job-alerts/unsubscribe", (c) => {
  const r = unsubscribeAlerts(c);
  return r.status === 200 ? c.json({ ok: true }) : c.json({ message: r.message }, r.status);
});

app.get("/api/job-alerts/unsubscribe", (c) => {
  const r = unsubscribeAlerts(c);
  return c.html(
    `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Job alerts</title>` +
    `<body style="font-family:system-ui,sans-serif;max-width:480px;margin:80px auto;padding:0 16px;color:#111">` +
    `<p>${r.message}</p><p><a href="https://truckdriverjobs.co/">Back to TruckDriverJobs.co</a></p></body>`,
    r.status,
  );
});

// ── Nightly job alert matching — 09:30 UTC ───────────────────────────────
registerScheduledTask({
  name: "Job alerts nightly digest",
  hourUTC: 9,
  minuteUTC: 30,
  fn: async () => {
    const RESEND_KEY = process.env.RESEND_API_KEY;
    if (!RESEND_KEY) { console.log("[Alerts] No RESEND_API_KEY — skipping"); return; }

    const DOMAIN = "https://truckdriverjobs.co";
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // Fetch all active alert subscriptions
    const alerts = db.prepare("SELECT * FROM job_alerts WHERE confirmed = 1").all() as any[];
    let sent = 0;

    for (const alert of alerts) {
      // Build query conditions for this subscriber's preferences
      const conditions: string[] = ["j.status = 'active'", "datetime(j.created_at) > datetime(?)"];
      const params: any[] = [cutoff];

      if (alert.route_type) { conditions.push("j.route_type = ?"); params.push(alert.route_type); }
      if (alert.equipment)  { conditions.push("j.equipment = ?");  params.push(alert.equipment); }
      if (alert.state)      { conditions.push("j.state = ?");       params.push(alert.state); }

      const jobs = db.prepare(
        `SELECT id, title, company, location, equipment, route_type, pay_rate, pay_period
         FROM jobs j WHERE ${conditions.join(" AND ")} ORDER BY j.created_at DESC LIMIT 5`
      ).all(...params) as any[];

      if (jobs.length === 0) continue;

      // Build email HTML
      const jobRows = jobs.map((j: any) => {
        const slug = toJobSlug(j.id, j.title ?? "", j.company ?? "");
        const pay = j.pay_rate ? `${j.pay_rate}${j.pay_period ? "/" + j.pay_period : ""}` : "";
        return `
          <tr>
            <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
              <a href="${DOMAIN}/jobs/${slug}" style="font-size:15px;font-weight:700;color:#1d4ed8;text-decoration:none;">${j.title}</a><br>
              <span style="font-size:13px;color:#6b7280;">${j.company} · ${j.location}${pay ? " · <strong>" + pay + "</strong>" : ""}</span>
            </td>
          </tr>`;
      }).join("");

      const filterDesc = [
        alert.route_type ? `Route: ${alert.route_type}` : "",
        alert.equipment  ? `Equipment: ${alert.equipment}` : "",
        alert.state      ? `State: ${alert.state}` : "",
      ].filter(Boolean).join(" | ") || "All CDL jobs";

      const html = `<!DOCTYPE html><html><body style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:20px;">
        <h2 style="color:#1d4ed8;">🚛 New CDL Jobs Match Your Alert</h2>
        <p style="color:#4b5563;font-size:14px;">Filter: <strong>${filterDesc}</strong> — ${jobs.length} new job${jobs.length > 1 ? "s" : ""} posted in the last 24 hours</p>
        <table width="100%" cellpadding="0" cellspacing="0">${jobRows}</table>
        <p style="margin-top:24px;">
          <a href="${DOMAIN}/jobs" style="background:#1d4ed8;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;">View All Jobs</a>
        </p>
        <p style="margin-top:32px;font-size:11px;color:#9ca3af;">
          You're receiving this because you subscribed to job alerts at truckdriverjobs.co.<br>
          <a href="${DOMAIN}/api/job-alerts/unsubscribe?email=${encodeURIComponent(alert.email)}&token=${signValue("unsub", String(alert.email).toLowerCase().trim())}" style="color:#9ca3af;">Unsubscribe</a>
        </p>
      </body></html>`;

      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { "Authorization": `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: "TruckDriverJobs <alerts@truckdriverjobs.co>",
            to: [alert.email],
            subject: `${jobs.length} new CDL job${jobs.length > 1 ? "s" : ""} match your alert`,
            html,
          }),
        });
        if (res.ok) {
          sent++;
          db.prepare("UPDATE job_alerts SET last_sent_at = ? WHERE id = ?")
            .run(new Date().toISOString(), alert.id);
        }
      } catch (e) {
        console.error("[Alerts] Failed to send to", alert.email, e);
      }
    }

    console.log(`[Alerts] Sent ${sent} job alert emails`);
  },
});

// ────────────────────────────────────────────────────────────────────────
// AI BLOG GENERATION
// POST /api/admin/blog/generate — generate a full SEO blog post via Claude Haiku
// ────────────────────────────────────────────────────────────────────────
app.post("/api/admin/blog/generate", async (c) => {
  const denied = requireAdmin(c);
  if (denied) return denied;

  const { topic, category = "Career Tips" } = await c.req.json().catch(() => ({}));
  if (!topic) return c.json({ message: "topic is required" }, 400);
  if (!process.env.DEEPSEEK_API_KEY) return c.json({ message: "DEEPSEEK_API_KEY not set in .env" }, 500);

  const prompt = `You are an SEO content expert writing for TruckDriverJobs.co, a CDL job board.

Write a comprehensive, SEO-optimized blog post about: "${topic}"

Return ONLY valid JSON with this exact structure (no markdown, no code blocks, just JSON):
{
  "title": "Engaging title with primary keyword near the start (60 chars max)",
  "slug": "url-friendly-slug-with-hyphens",
  "meta_description": "Compelling meta description 150-160 chars, includes primary keyword",
  "excerpt": "2-3 sentence summary for blog listing pages",
  "category": "${category}",
  "read_time": "X min read",
  "content": "Full markdown content here"
}

SEO content rules:
- 1200-1800 words total
- H2 headings every 200-300 words
- Include a "Frequently Asked Questions" H2 section at the end with 3-4 Q&A pairs using H3 for questions (Google featured snippets)
- Use the primary keyword naturally in the first paragraph, at least one H2, and the conclusion
- Write for truck drivers — practical, direct, no fluff
- Include specific numbers, facts, and actionable advice
- No keyword stuffing
- Markdown formatting: **bold** for emphasis, bullet lists where appropriate`;

  try {
    const raw = await callDeepSeek([{ role: "user", content: prompt }], 4096);

    // Strip code fences if model wrapped in them
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();

    let post: any;
    try {
      post = JSON.parse(cleaned);
    } catch {
      return c.json({ message: "Model returned invalid JSON", raw: raw.slice(0, 500) }, 500);
    }

    // Ensure slug is clean
    post.slug = (post.slug ?? "")
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");

    post.published_at = new Date().toISOString().split("T")[0];
    post.status = "published";
    post.featured = 0;

    return c.json({ post });
  } catch (e: any) {
    return c.json({ message: e?.message ?? "Generation failed" }, 500);
  }
});

/** POST /api/admin/blog/save-generated — save an AI-generated post to the DB */
app.post("/api/admin/blog/save-generated", async (c) => {
  const denied = requireAdmin(c);
  if (denied) return denied;

  const post = await c.req.json().catch(() => null);
  if (!post?.slug || !post?.title || !post?.content) {
    return c.json({ message: "slug, title, and content are required" }, 400);
  }

  // Check slug collision
  const existing = db.prepare("SELECT id FROM blog_posts WHERE slug = ?").get(post.slug) as any;
  if (existing) {
    post.slug = `${post.slug}-${Date.now()}`;
  }

  db.prepare(`
    INSERT INTO blog_posts
      (slug, title, content, excerpt, meta_description, category, read_time, published_at, featured, status)
    VALUES
      (@slug, @title, @content, @excerpt, @meta_description, @category, @read_time, @published_at, @featured, @status)
  `).run({
    slug: post.slug,
    title: post.title,
    content: post.content,
    excerpt: post.excerpt ?? null,
    meta_description: post.meta_description ?? null,
    category: post.category ?? "Career Tips",
    read_time: post.read_time ?? "5 min read",
    published_at: post.published_at ?? new Date().toISOString().split("T")[0],
    featured: post.featured ? 1 : 0,
    status: "published",
  });

  return c.json({ ok: true, slug: post.slug });
});

// ── Static file serving (production only — Vite handles this in dev) ────────
// Serves the built React app from dist/ and falls back to index.html for SPA routing
const STATIC_DIR = resolve(process.cwd(), "dist");

// ── Job slug helper (mirrors src/lib/jobSlug.ts) ─────────────────────────
function toJobSlug(id: number, title: string, company: string): string {
  const text = `${title}-at-${company}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${id}-${text}`;
}

// ── Strip HTML tags for plain-text fields (JSON-LD descriptions etc.) ────
function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// ── Server-side SEO injection ─────────────────────────────────────────────
// Intercepts job detail pages and injects correct title/meta/JSON-LD into
// the initial HTML so Googlebot sees full SEO data without executing JS.
// Also injects a crawlable <article> into the body so Googlebot reads real
// content even before executing JavaScript (fixes "Crawled - not indexed").
function injectSeoIntoHtml(html: string, patches: {
  title: string;
  description: string;
  canonical: string;
  jsonLd: Record<string, unknown>[];
  ogImage?: string;
  bodyContent?: string; // raw HTML injected into <body> before the React root
}): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const desc = esc(patches.description.slice(0, 160));
  const title = esc(patches.title);
  const canonical = patches.canonical;
  const ldScript = patches.jsonLd
    .map((ld) => jsonLdScript(ld))
    .join("\n");
  const imageTags = patches.ogImage
    ? `<meta property="og:image" content="${esc(patches.ogImage)}" />\n<meta name="twitter:image" content="${esc(patches.ogImage)}" />\n`
    : "";

  // Function replacers: a "$" in a job title or pay ("$1,500/week") must be
  // inserted as text, not read as a "$1" back-reference.
  const setAttr = (re: RegExp, value: string) => (h: string) => h.replace(re, (_m, a, b) => `${a}${value}${b}`);
  let result = [
    (h: string) => h.replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`),
    setAttr(/(<meta name="description" content=")[^"]*(")/, desc),
    setAttr(/(<link rel="canonical" href=")[^"]*(")/, esc(canonical)),
    setAttr(/(<meta property="og:title" content=")[^"]*(")/, title),
    setAttr(/(<meta property="og:description" content=")[^"]*(")/, desc),
    setAttr(/(<meta property="og:url" content=")[^"]*(")/, esc(canonical)),
    setAttr(/(<meta name="twitter:title" content=")[^"]*(")/, title),
    setAttr(/(<meta name="twitter:description" content=")[^"]*(")/, desc),
    (h: string) => h.replace("</head>", () => `${imageTags}${ldScript}\n</head>`),
  ].reduce((h, step) => step(h), html);

  // Inject crawlable body content right after <body> tag.
  // Styled visually hidden so it doesn't flash before React hydrates,
  // but fully readable by crawlers (NOT display:none — Google ignores that).
  if (patches.bodyContent) {
    const bodyContent = patches.bodyContent;
    result = result.replace(
      /<body([^>]*)>/,
      (_m, attrs) => `<body${attrs}><div id="ssr-content" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;">${bodyContent}</div>`
    );
  }

  return result;
}

// Slug maps live in src/lib/seoSlugs.ts and are shared with the React app,
// so a /cdl-jobs/ page added to the sitemap is always known to the server too.

// Replace the shell's robots meta instead of appending a second one.
const setRobots = (html: string, content: string) =>
  html.replace(/<meta name="robots" content="[^"]*"\s*\/?>/, () => `<meta name="robots" content="${content}" />`);

if (existsSync(STATIC_DIR)) {
  // Job detail pages — inject SEO before serving SPA shell
  app.get("/jobs/:id", (c) => {
    // Support both "/jobs/16" (legacy) and "/jobs/16-otr-dry-van-driver-at-werner" (slug)
    const rawId = c.req.param("id");
    const id = parseInt(rawId, 10); // parseInt stops at first non-digit, so both formats work
    let html: string;
    try {
      html = readFileSync(resolve(STATIC_DIR, "index.html"), "utf-8");
    } catch {
      return c.text("App not built. Run: npm run build", 503);
    }

    // Fetch job — including pay and location fields for rich JSON-LD
    const job = isNaN(id) ? null : db.prepare(
      "SELECT id, title, company, location, city, state, route_type, equipment, home_time, description, pay_rate, pay_period, created_at, updated_at, status, is_aggregated, external_apply_url FROM jobs WHERE id = ?"
    ).get(id) as any;

    const DOMAIN = "https://truckdriverjobs.co";

    // Unknown job ID — return a real 404 so Google doesn't soft-404 flag us
    if (!job) {
      return c.html(
        setRobots(html.replace(/<title>[^<]*<\/title>/, "<title>Job Not Found | TruckDriverJobs.co</title>"), "noindex,follow"),
        404
      );
    }

    // An inactive AGGREGATED listing (scraped from a third-party feed, not a
    // driving job posted on this site) has no link equity worth preserving —
    // unlike a real carrier posting that filled, it was never our own content.
    // Google's soft-404 detector correctly flags a 200+noindex "filled"
    // page here since there's nothing behind it; telling it 410 Gone instead
    // resolves that definitively rather than leaving it ambiguous.
    if (job.is_aggregated && job.status !== "active") {
      return c.html(
        setRobots(html.replace(/<title>[^<]*<\/title>/, "<title>Listing No Longer Available | TruckDriverJobs.co</title>"), "noindex,follow"),
        410
      );
    }

    const jobSlug = toJobSlug(job.id, job.title ?? "", job.company ?? "");
    const isExpired = job.status !== "active";
    const canonical = `${DOMAIN}/jobs/${jobSlug}`;
    const titleText = isExpired
      ? `${job.title} at ${job.company} (Position Filled)`
      : `${job.title} at ${job.company}`;
    const descText = isExpired
      ? `This ${job.title} position at ${job.company} in ${job.location} has been filled. Browse similar open CDL driving jobs on TruckDriverJobs.co.`
      : [
          `${job.title} at ${job.company} in ${job.location}.`,
          job.route_type ? `${job.route_type} route.` : "",
          job.equipment ? `${job.equipment} equipment.` : "",
          job.home_time ? `${job.home_time} home time.` : "",
          "Apply in 30 seconds — no resume needed.",
        ].filter(Boolean).join(" ");

    // Plain-text description for JSON-LD (strip HTML tags if present)
    const plainDesc = job.description ? stripHtml(job.description) : descText;

    // validThrough: 45 days from posting (jobs auto-expire after 45 days). For
    // an expired job, report the real (past) expiry date instead — Google
    // treats a JobPosting with a past validThrough as filled, not misleading.
    const datePosted = (job.created_at ?? new Date().toISOString()).split("T")[0];
    const postedMs = job.created_at ? new Date(job.created_at).getTime() : Date.now();
    const validThrough = isExpired
      ? new Date(job.updated_at ?? Date.now()).toISOString().split("T")[0]
      : new Date(postedMs + 45 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

    // Similar still-open jobs to funnel link equity/users once a posting fills
    const similarJobs = isExpired
      ? (db.prepare(
          "SELECT id, title, company, location, pay_rate FROM jobs WHERE status='active' AND (equipment = ? OR state = ?) AND id != ? ORDER BY created_at DESC LIMIT 4"
        ).all(job.equipment, job.state, job.id) as any[])
      : [];

    const jsonLdJob = buildJobPostingJsonLd(job, { canonical, description: plainDesc, datePosted, validThrough });
    if (isExpired) jsonLdJob["jobImmediateStart"] = false;

    // Links to the matching /cdl-jobs/ pages, so job pages are not dead ends for crawlers
    const jobStateCode = stateCode(job);
    const jobStateSlug = stateSlug(jobStateCode);
    const related: { href: string; label: string }[] = [];
    if (jobStateSlug && STATE_SLUGS[jobStateSlug]) related.push({ href: `${DOMAIN}/cdl-jobs/${jobStateSlug}`, label: `CDL jobs in ${stateFullName(jobStateCode)}` });
    const routeSlug = Object.keys(ROUTE_SLUGS).find((k) => ROUTE_SLUGS[k].dbValue === job.route_type);
    if (routeSlug) related.push({ href: `${DOMAIN}/cdl-jobs/${routeSlug}`, label: `${job.route_type} truck driving jobs` });
    const equipValue = job.equipment === "Refrigerated" ? "Reefer" : job.equipment;
    const equipSlug = Object.keys(EQUIPMENT_SLUGS).find((k) => EQUIPMENT_SLUGS[k].dbValue === equipValue);
    if (equipSlug) related.push({ href: `${DOMAIN}/cdl-jobs/${equipSlug}`, label: `${EQUIPMENT_SLUGS[equipSlug].label} truck driver jobs` });
    related.push({ href: `${DOMAIN}/jobs`, label: "All CDL truck driving jobs" });

    const statePage = related[0] && related[0].href.includes(`/cdl-jobs/${jobStateSlug}`) ? related[0] : null;
    const breadcrumb: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": `${DOMAIN}/` },
        { "@type": "ListItem", "position": 2, "name": "CDL Jobs", "item": `${DOMAIN}/jobs` },
        ...(statePage ? [{ "@type": "ListItem", "position": 3, "name": statePage.label, "item": statePage.href }] : []),
        { "@type": "ListItem", "position": statePage ? 4 : 3, "name": titleText, "item": canonical },
      ],
    };

    const jsonLd: Record<string, unknown>[] = [jsonLdJob, breadcrumb];

    // ── Crawlable body block for Googlebot ──────────────────────────────────
    // Googlebot reads this before executing JS. Fixes "Crawled - currently not
    // indexed" caused by crawlers seeing an empty SPA shell on first pass.
    const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const payLine = job.pay_rate
      ? `<p><strong>Pay:</strong> ${escHtml(job.pay_rate)}${job.pay_period ? " / " + escHtml(job.pay_period) : ""}</p>`
      : "";
    const tags = [job.route_type, job.equipment, job.home_time].filter(Boolean).map(escHtml);
    const similarJobsHtml = similarJobs.map((j: any) => {
      const simSlug = toJobSlug(j.id, j.title ?? "", j.company ?? "");
      return `<li><a href="${DOMAIN}/jobs/${simSlug}">${escHtml(j.title)} at ${escHtml(j.company)} — ${escHtml(j.location)}${j.pay_rate ? " · " + escHtml(j.pay_rate) : ""}</a></li>`;
    }).join("\n");

    // Expired jobs stay live at a 200 with the original content preserved
    // (instead of 301-redirecting to a generic search page), so the URL keeps
    // its crawl history and link equity instead of being dropped from the
    // index on re-crawl. This mirrors how Indeed/ZipRecruiter handle filled
    // postings.
    const bodyContent = isExpired
      ? `
      <article>
        <h1>${escHtml(job.title)} at ${escHtml(job.company)} (Position Filled)</h1>
        <p><strong>Location:</strong> ${escHtml(job.location)}</p>
        <p><em>This position is no longer accepting applications.</em></p>
        ${tags.length ? `<p>${tags.join(" · ")}</p>` : ""}
        <section>
          <h2>Original Job Description</h2>
          <p>${escHtml(plainDesc)}</p>
        </section>
        ${similarJobs.length ? `<h2>Similar Open Positions</h2><ul>${similarJobsHtml}</ul>` : ""}
        <p>Posted: ${datePosted} · Filled: ${validThrough}</p>
        <p><a href="${DOMAIN}/jobs">Browse all open CDL truck driving jobs</a></p>
      </article>`
      : `
      <article>
        <h1>${escHtml(job.title)} at ${escHtml(job.company)}</h1>
        <p><strong>Location:</strong> ${escHtml(job.location)}</p>
        ${payLine}
        ${tags.length ? `<p>${tags.join(" · ")}</p>` : ""}
        <section>
          <h2>Job Description</h2>
          <p>${escHtml(plainDesc)}</p>
        </section>
        <p><strong>Apply:</strong> <a href="${canonical}">Apply now at TruckDriverJobs.co</a></p>
        <p>Posted: ${datePosted} · Expires: ${validThrough}</p>
        <nav><h2>More jobs like this</h2><ul>${related.map((r) => `<li><a href="${r.href}">${escHtml(r.label)}</a></li>`).join("")}</ul></nav>
      </article>`;

    // A filled posting stays reachable for visitors and keeps passing link
    // equity via follow, but is noindexed: Google treats an indexable
    // "position filled" page as a soft 404.
    const page = injectSeoIntoHtml(html, { title: titleText, description: descText, canonical, jsonLd, bodyContent });
    return c.html(isExpired ? setRobots(page, "noindex,follow") : page);
  });

  // Programmatic SEO pages — /cdl-jobs/:slug
  app.get("/cdl-jobs/:slug", (c) => {
    const slug = c.req.param("slug");
    let html: string;
    try {
      html = readFileSync(resolve(STATIC_DIR, "index.html"), "utf-8");
    } catch {
      return c.text("App not built. Run: npm run build", 503);
    }

    const DOMAIN = "https://truckdriverjobs.co";
    const canonical = `${DOMAIN}/cdl-jobs/${slug}`;

    const resolved = resolveSlug(slug);

    // Unknown slug: a real 404, not the bare app shell at 200 (a soft 404).
    if (!resolved) {
      return c.html(
        setRobots(html.replace(/<title>[^<]*<\/title>/, "<title>Page Not Found | TruckDriverJobs.co</title>"), "noindex,follow"),
        404
      );
    }

    let titleText: string, descText: string;
    let where: string, params: string[];
    const year = new Date().getFullYear();

    if (resolved.type === "state") {
      const st = resolved.state;
      where = "(state = ? OR state = ?)";
      params = [st.abbr, st.name];
      titleText = `CDL Jobs in ${st.name} (${year})`;
    } else if (resolved.type === "equipment") {
      where = "equipment = ?";
      params = [resolved.equipment.dbValue];
      titleText = `${resolved.equipment.label} CDL Truck Driving Jobs`;
    } else {
      where = "route_type = ?";
      params = [resolved.route.dbValue];
      titleText = `${resolved.route.label} CDL Truck Driving Jobs (${year})`;
    }

    const row = db.prepare(`SELECT COUNT(*) as c FROM jobs WHERE status='active' AND ${where}`).get(...params) as any;
    const count: number = row?.c ?? 0;

    if (resolved.type === "state") {
      descText = `Find ${count} CDL truck driving jobs in ${resolved.state.name} from verified carriers. Dry Van, Flatbed, Reefer and Tanker positions available. Apply in 30 seconds — no resume needed.`;
    } else if (resolved.type === "equipment") {
      descText = `Find ${count} ${resolved.equipment.label} CDL truck driving jobs across the US from verified carriers. OTR, Regional, and Local routes available. Apply in 30 seconds — no resume needed.`;
    } else {
      descText = `Find ${count} ${resolved.route.shortDesc} CDL truck driving jobs from verified carriers. Dry Van, Flatbed, Reefer and Tanker positions available. Apply in 30 seconds — no resume needed.`;
    }

    const jsonLd: Record<string, unknown>[] = [{
      "@context": "https://schema.org",
      "@type": "ItemList",
      "name": titleText,
      "description": descText,
      "url": canonical,
      "numberOfItems": count,
    }];

    // Fetch top 5 jobs for this page to inject crawlable content
    const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const topJobs = db.prepare(
      `SELECT id, title, company, location, pay_rate FROM jobs WHERE status='active' AND ${where} ORDER BY created_at DESC LIMIT 5`
    ).all(...params) as any[];
    const jobListHtml = topJobs.map((j: any) => {
      const slug = toJobSlug(j.id, j.title ?? "", j.company ?? "");
      return `<li><a href="https://truckdriverjobs.co/jobs/${slug}">${escHtml(j.title)} at ${escHtml(j.company)} — ${escHtml(j.location)}${j.pay_rate ? " · " + escHtml(j.pay_rate) : ""}</a></li>`;
    }).join("\n");
    const cdlBodyContent = `
      <article>
        <h1>${escHtml(titleText)}</h1>
        <p>${escHtml(descText)}</p>
        ${topJobs.length ? `<h2>Recent Openings</h2><ul>${jobListHtml}</ul>` : ""}
        <p><a href="https://truckdriverjobs.co/jobs">View all CDL truck driving jobs</a></p>
      </article>`;

    const cdlPage = injectSeoIntoHtml(html, { title: titleText, description: descText, canonical, jsonLd, bodyContent: cdlBodyContent });
    // No open jobs means a near-empty listing, which Google reads as a soft 404.
    return c.html(count === 0 ? setRobots(cdlPage, "noindex,follow") : cdlPage);
  });

  // Blog post pages — inject SEO before serving SPA shell
  app.get("/blog/:slug", (c) => {
    const slug = c.req.param("slug");
    let html: string;
    try {
      html = readFileSync(resolve(STATIC_DIR, "index.html"), "utf-8");
    } catch {
      return c.text("App not built. Run: npm run build", 503);
    }

    const post = db.prepare(
      "SELECT slug, title, excerpt, meta_description, content, category, image_url, published_at, updated_at FROM blog_posts WHERE slug = ? AND status = 'published'"
    ).get(slug) as any;

    if (!post) {
      return c.html(
        setRobots(html.replace(/<title>[^<]*<\/title>/, "<title>Post Not Found | TruckDriverJobs.co</title>"), "noindex,follow"),
        404
      );
    }

    const DOMAIN = "https://truckdriverjobs.co";
    const canonical = `${DOMAIN}/blog/${post.slug}`;
    const titleText = post.title;
    const descText = post.meta_description || post.excerpt || "";
    const dateModified = post.updated_at || post.published_at;

    const jsonLd: Record<string, unknown>[] = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": DOMAIN },
          { "@type": "ListItem", "position": 2, "name": "The Dispatch", "item": `${DOMAIN}/blog` },
          { "@type": "ListItem", "position": 3, "name": post.title },
        ],
      },
      {
        "@context": "https://schema.org",
        "@type": "Article",
        "headline": post.title,
        "description": descText,
        "image": post.image_url ?? undefined,
        "datePublished": post.published_at,
        "dateModified": dateModified,
        "author": { "@type": "Organization", "name": "TruckDriverJobs.co Editorial Team", "url": DOMAIN },
        "publisher": {
          "@type": "Organization",
          "name": "TruckDriverJobs.co",
          "url": DOMAIN,
          "logo": { "@type": "ImageObject", "url": `${DOMAIN}/logo.png`, "width": 200, "height": 60 },
        },
        "mainEntityOfPage": { "@type": "WebPage", "@id": canonical },
      },
    ];

    // Crawlable body block — Googlebot reads this before executing JS
    const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const plainContent = post.content ? stripHtml(post.content).slice(0, 2000) : (post.excerpt ?? "");
    const blogBodyContent = `
      <article>
        <h1>${escHtml(post.title)}</h1>
        <p><strong>Category:</strong> ${escHtml(post.category ?? "")}</p>
        <p><strong>Published:</strong> ${post.published_at ?? ""}</p>
        ${post.excerpt ? `<p>${escHtml(post.excerpt)}</p>` : ""}
        <section>${escHtml(plainContent)}</section>
      </article>`;

    return c.html(injectSeoIntoHtml(html, {
      title: titleText,
      description: descText,
      canonical,
      jsonLd,
      ogImage: post.image_url ?? undefined,
      bodyContent: blogBodyContent,
    }));
  });

  // ── Server-side SEO: home page (/), /jobs listing, /blog listing ──────────
  // These pages are otherwise served as a bare SPA shell — Googlebot sees no
  // title, description, or structured data until JavaScript executes.

  app.get("/", (c) => {
    let html: string;
    try { html = readFileSync(resolve(STATIC_DIR, "index.html"), "utf-8"); } catch { return c.text("App not built.", 503); }
    const DOMAIN = "https://truckdriverjobs.co";
    const activeRow = db.prepare("SELECT COUNT(*) as c FROM jobs WHERE status='active'").get() as any;
    const activeCount = activeRow?.c ?? 0;
    const featuredJobs = db.prepare(
      "SELECT id, title, company, location, pay_rate FROM jobs WHERE status='active' ORDER BY created_at DESC LIMIT 6"
    ).all() as any[];
    const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const jobItems = featuredJobs.map((j: any, i: number) => ({
      "@type": "ListItem",
      "position": i + 1,
      "url": `${DOMAIN}/jobs/${toJobSlug(j.id, j.title ?? "", j.company ?? "")}`,
      "name": `${j.title} at ${j.company}`,
    }));
    const jsonLd: Record<string, unknown>[] = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": "TruckDriverJobs.co",
        "url": DOMAIN,
        "potentialAction": { "@type": "SearchAction", "target": `${DOMAIN}/jobs?q={search_term_string}`, "query-input": "required name=search_term_string" },
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": "TruckDriverJobs.co",
        "url": DOMAIN,
        "logo": { "@type": "ImageObject", "url": `${DOMAIN}/logo.png`, "width": 200, "height": 60 },
        "sameAs": ["https://www.facebook.com/truckdriverjobs", "https://www.instagram.com/truckdriverjobs"],
        "areaServed": "US",
        "contactPoint": { "@type": "ContactPoint", "contactType": "customer support", "availableLanguage": "English" },
      },
      ...(jobItems.length ? [{
        "@context": "https://schema.org",
        "@type": "ItemList",
        "name": "Latest CDL Truck Driving Jobs",
        "numberOfItems": activeCount,
        "itemListElement": jobItems,
      }] : []),
    ];
    const jobListHtml = featuredJobs.map((j: any) => {
      const slug = toJobSlug(j.id, j.title ?? "", j.company ?? "");
      return `<li><a href="${DOMAIN}/jobs/${slug}">${escHtml(j.title)} at ${escHtml(j.company)} — ${escHtml(j.location)}${j.pay_rate ? " · " + escHtml(j.pay_rate) : ""}</a></li>`;
    }).join("\n");
    const bodyContent = `
      <article>
        <h1>CDL Truck Driving Jobs Across America</h1>
        <p>Find ${activeCount} verified CDL Class A truck driving jobs across all 48 states. Dry Van, Flatbed, Reefer, Tanker, OTR, Regional, Local and Dedicated routes. Apply in 30 seconds — no resume needed.</p>
        ${featuredJobs.length ? `<h2>Latest CDL Jobs</h2><ul>${jobListHtml}</ul>` : ""}
        <p><a href="${DOMAIN}/jobs">Browse all ${activeCount} CDL truck driving jobs</a></p>
      </article>`;
    return c.html(injectSeoIntoHtml(html, {
      title: `${activeCount > 0 ? activeCount + " " : ""}CDL Trucking Jobs Across America | TruckDriverJobs.co`,
      description: `Find ${activeCount} verified CDL Class A truck driving jobs across all 48 states. No resume needed — apply in 30 seconds. OTR, Regional, Local and Dedicated routes available.`,
      canonical: `${DOMAIN}/`,
      jsonLd,
      bodyContent,
    }));
  });

  app.get("/jobs", (c) => {
    let html: string;
    try { html = readFileSync(resolve(STATIC_DIR, "index.html"), "utf-8"); } catch { return c.text("App not built.", 503); }
    const DOMAIN = "https://truckdriverjobs.co";
    const activeRow = db.prepare("SELECT COUNT(*) as c FROM jobs WHERE status='active'").get() as any;
    const activeCount = activeRow?.c ?? 0;
    // Paginated crawlable list: /jobs?page=N, 50 per page, so every active job is linked from a crawlable page
    const PER_PAGE = 50;
    const totalPages = Math.max(1, Math.ceil(activeCount / PER_PAGE));
    const page = Math.min(totalPages, Math.max(1, parseInt(c.req.query("page") ?? "1", 10) || 1));
    const pageUrl = (n: number) => (n <= 1 ? `${DOMAIN}/jobs` : `${DOMAIN}/jobs?page=${n}`);
    const recentJobs = db.prepare(
      "SELECT id, title, company, location, pay_rate, equipment, route_type FROM jobs WHERE status='active' ORDER BY created_at DESC LIMIT ? OFFSET ?"
    ).all(PER_PAGE, (page - 1) * PER_PAGE) as any[];
    const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const jobItems = recentJobs.map((j: any, i: number) => ({
      "@type": "ListItem",
      "position": (page - 1) * PER_PAGE + i + 1,
      "url": `${DOMAIN}/jobs/${toJobSlug(j.id, j.title ?? "", j.company ?? "")}`,
      "name": `${j.title} at ${j.company} — ${j.location}`,
    }));
    const jsonLd: Record<string, unknown>[] = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": DOMAIN },
          { "@type": "ListItem", "position": 2, "name": "CDL Jobs", "item": `${DOMAIN}/jobs` },
        ],
      },
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        "name": "CDL Truck Driving Jobs",
        "description": `Browse ${activeCount} verified CDL truck driving jobs across all 48 states.`,
        "url": pageUrl(page),
        "numberOfItems": activeCount,
        "itemListElement": jobItems,
      },
    ];
    const jobListHtml = recentJobs.map((j: any) => {
      const slug = toJobSlug(j.id, j.title ?? "", j.company ?? "");
      return `<li><a href="${DOMAIN}/jobs/${slug}">${escHtml(j.title)} at ${escHtml(j.company)} — ${escHtml(j.location)}${j.pay_rate ? " · " + escHtml(j.pay_rate) : ""}</a></li>`;
    }).join("\n");
    const bodyContent = `
      <article>
        <h1>CDL Truck Driving Jobs — ${activeCount} Open Positions</h1>
        <p>Browse ${activeCount} verified CDL Class A truck driving jobs across all 48 states. Dry Van, Flatbed, Reefer, Tanker, OTR, Regional, Local and Dedicated routes available. Apply in 30 seconds — no resume needed.</p>
        ${recentJobs.length ? `<h2>${page > 1 ? `Openings, page ${page} of ${totalPages}` : "Recent Openings"}</h2><ul>${jobListHtml}</ul>` : ""}
        ${totalPages > 1 ? `<nav aria-label="Job pages">${page > 1 ? `<a rel="prev" href="${pageUrl(page - 1)}">Previous page</a> ` : ""}${page < totalPages ? `<a rel="next" href="${pageUrl(page + 1)}">Next page</a>` : ""}</nav>` : ""}
      </article>`;
    return c.html(injectSeoIntoHtml(html, {
      title: `${activeCount > 0 ? activeCount + " " : ""}CDL Truck Driving Jobs${page > 1 ? ` (Page ${page})` : ""} | TruckDriverJobs.co`,
      description: `Browse ${activeCount} verified CDL Class A truck driving jobs. OTR, Regional, Local routes. Dry Van, Flatbed, Reefer, Tanker. No resume needed — apply in 30 seconds.`,
      canonical: pageUrl(page),
      jsonLd,
      bodyContent,
    }));
  });

  app.get("/blog", (c) => {
    let html: string;
    try { html = readFileSync(resolve(STATIC_DIR, "index.html"), "utf-8"); } catch { return c.text("App not built.", 503); }
    const DOMAIN = "https://truckdriverjobs.co";
    const posts = db.prepare(
      "SELECT slug, title, excerpt, published_at FROM blog_posts WHERE status='published' ORDER BY published_at DESC LIMIT 10"
    ).all() as any[];
    const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const postItems = posts.map((p: any, i: number) => ({
      "@type": "ListItem",
      "position": i + 1,
      "url": `${DOMAIN}/blog/${p.slug}`,
      "name": p.title,
    }));
    const jsonLd: Record<string, unknown>[] = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": DOMAIN },
          { "@type": "ListItem", "position": 2, "name": "The Dispatch", "item": `${DOMAIN}/blog` },
        ],
      },
      {
        "@context": "https://schema.org",
        "@type": "Blog",
        "name": "The Dispatch — CDL Trucking News & Advice",
        "description": "Trucking industry news, CDL tips, pay guides, and career advice for professional truck drivers.",
        "url": `${DOMAIN}/blog`,
        "publisher": {
          "@type": "Organization",
          "name": "TruckDriverJobs.co",
          "url": DOMAIN,
          "logo": { "@type": "ImageObject", "url": `${DOMAIN}/logo.png`, "width": 200, "height": 60 },
        },
        ...(postItems.length ? { "blogPost": postItems } : {}),
      },
    ];
    const postListHtml = posts.map((p: any) =>
      `<li><a href="${DOMAIN}/blog/${p.slug}">${escHtml(p.title)}</a>${p.excerpt ? ` — ${escHtml(p.excerpt)}` : ""}</li>`
    ).join("\n");
    const bodyContent = `
      <article>
        <h1>The Dispatch — CDL Trucking News &amp; Advice</h1>
        <p>Trucking industry news, CDL tips, pay guides, and career advice for professional truck drivers.</p>
        ${posts.length ? `<h2>Latest Articles</h2><ul>${postListHtml}</ul>` : ""}
      </article>`;
    return c.html(injectSeoIntoHtml(html, {
      title: "The Dispatch — CDL Trucking News & Advice | TruckDriverJobs.co",
      description: "Trucking industry news, CDL tips, pay guides, and career advice for professional truck drivers. Stay informed with The Dispatch.",
      canonical: `${DOMAIN}/blog`,
      jsonLd,
      bodyContent,
    }));
  });

  // index.html itself must never be cached: it's the only thing that
  // references the current build's content-hashed JS/CSS filenames, so a
  // stale cached copy keeps serving a deploy's OLD bundle indefinitely (this
  // is why the admin can look unchanged after a deploy even though the
  // server is running the new build). The hashed asset files under dist/
  // that serveStatic serves below are safe to cache hard — their filename
  // changes whenever their content does — so this only touches HTML.
  app.use("/*", async (c, next) => {
    await next();
    if (c.res.headers.get("content-type")?.includes("text/html")) {
      c.header("Cache-Control", "no-cache, must-revalidate");
    }
  });

  app.use("/*", serveStatic({ root: "./dist" }));
  app.notFound((c) => {
    // SPA fallback — let React Router handle the route
    try {
      const html = readFileSync(resolve(STATIC_DIR, "index.html"), "utf-8");
      return c.html(html);
    } catch {
      return c.text("App not built. Run: npm run build", 404);
    }
  });
  console.log(`📁 Serving static files from ${STATIC_DIR}`);
}

// ────────────────────────────────────────────────────────────────────────
// STARTUP SCRAPE
// If the DB has fewer than 20 active jobs (fresh install, wiped DB, etc.),
// run Jobicy + carrier scraping immediately so the site has content right away.
// This fires once on process start, before the first nightly window.
// ────────────────────────────────────────────────────────────────────────
{
  const activeCount = (db.prepare("SELECT COUNT(*) as n FROM jobs WHERE status = 'active'").get() as any).n as number;
  if (activeCount < 20) {
    console.log(`[Startup] Only ${activeCount} active jobs — running immediate scrape…`);
    // Run async so the HTTP server starts without delay
    (async () => {
      // Jobicy first (fastest, most reliable)
      try {
        const jobs = await fetchJobicyJobs();
        const { inserted, updated } = upsertJobs(jobs);
        console.log(`[Startup/Jobicy] ${jobs.length} fetched — ${inserted} new, ${updated} updated`);
      } catch (e) { console.warn("[Startup/Jobicy] Failed:", e); }

      // Then scrape the first 10 carriers for quick initial population
      const initialCarriers = CARRIERS.slice(0, 10);
      const results = await Promise.allSettled(initialCarriers.map((cc) => scrapeCarrier(cc)));
      let cInserted = 0, cUpdated = 0;
      for (const r of results) {
        if (r.status === "fulfilled" && r.value.jobs?.length) {
          const counts = upsertJobs(r.value.jobs);
          cInserted += counts.inserted;
          cUpdated += counts.updated;
        }
      }
      console.log(`[Startup/Carriers] 10 carriers — ${cInserted} new, ${cUpdated} updated`);

      const newTotal = (db.prepare("SELECT COUNT(*) as n FROM jobs WHERE status = 'active'").get() as any).n;
      console.log(`[Startup] Complete — ${newTotal} active jobs now in DB`);
    })();
  } else {
    console.log(`[Startup] DB healthy — ${activeCount} active jobs`);
  }
}

// Extra job sources (CPC XML feeds, Jooble, nightly JobDataLake/SerpApi)
// and the nightly off-topic cleanup. See server/extraSources.ts.
registerExtraSources({ db, upsertJobs });

// ────────────────────────────────────────────────────────────────────────
const PORT = Number(process.env.PORT ?? 3001);
serve({ fetch: app.fetch, port: PORT }, (info) => {
  console.log(`✅ TDJ API running on http://localhost:${info.port}`);
});
