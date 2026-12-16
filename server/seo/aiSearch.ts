/**
 * Visibility in AI answers (ChatGPT, Claude, Perplexity, Copilot, Gemini) and Bing.
 *
 * - /llms.txt       short, plain-text map of the site with live job counts (llmstxt.org format)
 * - /llms-full.txt  the newest open jobs as plain text, one line each, with links
 * - IndexNow        tells Bing (which ChatGPT search and Copilot read) about new
 *                   and removed job pages every night. Needs INDEXNOW_KEY (any
 *                   8-128 letters/digits you choose); the key file is served here.
 *
 * Call registerAiSearch(app, db) before the static file handler.
 */
import type { Hono } from "hono";
import type Database from "better-sqlite3";
import { registerScheduledTask } from "../scheduler.js";
import { stateCode, stateName, stateSlug } from "./jobPosting.js";
import { STATE_SLUGS, EQUIPMENT_SLUGS, ROUTE_SLUGS } from "../../src/lib/seoSlugs.js";

const DOMAIN = "https://truckdriverjobs.co";

/** The /cdl-jobs/ pages, from the slug maps the server and the React app share. */
const ROUTE_PAGES: Record<string, string> = Object.fromEntries(
  Object.entries(ROUTE_SLUGS).map(([slug, r]) => [slug, r.dbValue]));
const EQUIPMENT_PAGES: Record<string, string[]> = Object.fromEntries(
  Object.entries(EQUIPMENT_SLUGS).map(([slug, e]) => [slug, e.dbValue === "Reefer" ? ["Reefer", "Refrigerated"] : [e.dbValue]]));
const STATE_PAGES = new Set(Object.keys(STATE_SLUGS));

const jobCount = (n: number) => `${n} open ${n === 1 ? "job" : "jobs"}`;

/** Mirrors src/lib/jobSlug.ts */
export function toJobSlug(id: number, title: string, company: string): string {
  const text = `${title}-at-${company}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `${id}-${text}`;
}

type ActiveJob = {
  id: number; title: string; company: string; location: string | null; state: string | null;
  route_type: string | null; equipment: string | null; pay_rate: string | null; created_at: string | null;
  category: string | null;
};

function activeJobs(db: Database.Database, limit: number): ActiveJob[] {
  return db.prepare(
    `SELECT id, title, company, location, state, route_type, equipment, pay_rate, created_at, category
     FROM jobs WHERE status = 'active' ORDER BY created_at DESC LIMIT ?`
  ).all(limit) as ActiveJob[];
}

function oneLine(s: string | null | undefined): string {
  return (s ?? "").replace(/\s+/g, " ").trim();
}

export function buildLlmsTxt(db: Database.Database): string {
  const total = (db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'active'").get() as { n: number }).n;
  const jobs = activeJobs(db, 20000);

  const byState = new Map<string, number>();
  const byRoute = new Map<string, number>();
  const byEquip = new Map<string, number>();
  const byCategory = new Map<string, number>();
  for (const j of jobs) {
    const cat = j.category || "CDL Driving";
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + 1);
    const slug = stateSlug(stateCode(j));
    if (slug) byState.set(slug, (byState.get(slug) ?? 0) + 1);
    if (j.route_type) byRoute.set(j.route_type, (byRoute.get(j.route_type) ?? 0) + 1);
    if (j.equipment) byEquip.set(j.equipment, (byEquip.get(j.equipment) ?? 0) + 1);
  }
  const today = new Date().toISOString().slice(0, 10);

  const routeLines = Object.entries(ROUTE_PAGES).map(([slug, label]) =>
    `- [${label} CDL truck driving jobs](${DOMAIN}/cdl-jobs/${slug}): ${jobCount(byRoute.get(label) ?? 0)}`);
  const equipLines = Object.entries(EQUIPMENT_PAGES).map(([slug, labels]) => {
    const n = labels.reduce((sum, l) => sum + (byEquip.get(l) ?? 0), 0);
    return `- [${labels[0]} truck driver jobs](${DOMAIN}/cdl-jobs/${slug}): ${jobCount(n)}`;
  });
  const stateLines = [...STATE_PAGES]
    .map((slug) => ({ slug, n: byState.get(slug) ?? 0 }))
    .sort((a, b) => b.n - a.n)
    .map(({ slug, n }) => {
      const name = slug.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
      return `- [CDL jobs in ${name}](${DOMAIN}/cdl-jobs/${slug}): ${jobCount(n)}`;
    });

  const drivingCount = byCategory.get("CDL Driving") ?? 0;
  const officeLines = [...byCategory.entries()]
    .filter(([cat]) => cat !== "CDL Driving")
    .sort((a, b) => b[1] - a[1])
    .map(([cat, n]) => `- [${cat} jobs at trucking companies](${DOMAIN}/jobs?type=office&category=${encodeURIComponent(cat)}): ${jobCount(n)}`);

  return [
    "# TruckDriverJobs.co",
    "",
    `> Job board for CDL truck drivers and the trucking industry in the United States. ${total} open jobs on ${today} `
      + `(${drivingCount} of them driving jobs, the rest in dispatch, maintenance, safety, ELD and operations), `
      + "updated every night from carrier career sites and job feeds. Drivers can browse by state, route type "
      + "(OTR, regional, local, dedicated) and trailer type, and apply in about 30 seconds without a resume.",
    "",
    "Every job page shows the employer, location, pay when the employer lists it, route type, trailer type and "
      + "home time, and carries schema.org JobPosting data. Jobs that are filled or no longer listed by the "
      + "employer are taken down. For the newest jobs as plain text, see the full list below.",
    "",
    "## Find jobs",
    `- [All open jobs](${DOMAIN}/jobs): ${total} jobs, newest first`,
    `- [CDL driving jobs](${DOMAIN}/jobs?type=driving): ${jobCount(drivingCount)}`,
    `- [Office and support jobs at trucking companies](${DOMAIN}/jobs?type=office): ${jobCount(total - drivingCount)}`,
    `- [Newest jobs as plain text](${DOMAIN}/llms-full.txt): title, company, location, pay and link for each job`,
    `- [Get matched to jobs](${DOMAIN}/match): answer a few questions and get matching jobs`,
    "",
    "## By route type",
    ...routeLines,
    "",
    "## By trailer type",
    ...equipLines,
    "",
    "## By state",
    ...stateLines,
    "",
    ...(officeLines.length ? ["## Office and support jobs by type", ...officeLines, ""] : []),
    "## For drivers and carriers",
    `- [Trucking career advice and pay guides](${DOMAIN}/blog)`,
    `- [Hiring drivers? Post jobs for carriers](${DOMAIN}/for-fleets)`,
    `- [Privacy policy](${DOMAIN}/privacy)`,
    "",
    "## Optional",
    `- [Sitemap](${DOMAIN}/sitemap.xml)`,
    "",
  ].join("\n");
}

export function buildLlmsFullTxt(db: Database.Database, limit = 1000): string {
  const jobs = activeJobs(db, limit);
  const total = (db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'active'").get() as { n: number }).n;
  const lines = jobs.map((j) => {
    const code = stateCode(j);
    const where = oneLine(j.location) || (code ? stateName(code) : "") || "United States";
    const facts = [where, oneLine(j.route_type), oneLine(j.equipment), oneLine(j.pay_rate)].filter(Boolean).join(" · ");
    const posted = (j.created_at ?? "").slice(0, 10);
    return `- [${oneLine(j.title)} at ${oneLine(j.company)}](${DOMAIN}/jobs/${toJobSlug(j.id, j.title ?? "", j.company ?? "")}): ${facts}${posted ? ` · posted ${posted}` : ""}`;
  });
  return [
    "# TruckDriverJobs.co: open CDL truck driving jobs",
    "",
    `> The ${jobs.length} newest of ${total} open jobs on ${new Date().toISOString().slice(0, 10)}. `
      + "Each link opens the job page with the full description and a 30-second application.",
    "",
    "## Jobs",
    ...lines,
    "",
  ].join("\n");
}

/** Submit URLs to IndexNow (Bing, Yandex, Seznam, Naver share submissions). */
export async function submitIndexNow(urls: string[]): Promise<void> {
  const key = process.env.INDEXNOW_KEY;
  if (!key || !/^[a-zA-Z0-9-]{8,128}$/.test(key) || !urls.length) return;
  for (let i = 0; i < urls.length; i += 10000) {
    const batch = urls.slice(i, i + 10000);
    try {
      const res = await fetch("https://api.indexnow.org/indexnow", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ host: "truckdriverjobs.co", key, keyLocation: `${DOMAIN}/${key}.txt`, urlList: batch }),
        signal: AbortSignal.timeout(30_000),
      });
      console.log(`[IndexNow] submitted ${batch.length} URL(s) → HTTP ${res.status}`);
    } catch (e) {
      console.warn("[IndexNow] submit failed:", e);
    }
  }
}

export function registerAiSearch(app: Hono, db: Database.Database): void {
  const text = (body: string) =>
    new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });

  app.get("/llms.txt", () => text(buildLlmsTxt(db)));
  app.get("/llms-full.txt", () => text(buildLlmsFullTxt(db)));

  const key = process.env.INDEXNOW_KEY;
  if (key && /^[a-zA-Z0-9-]{8,128}$/.test(key)) {
    app.get(`/${key}.txt`, () => text(key));
  }

  // After the nightly imports and cleanups (last one 09:20 UTC)
  registerScheduledTask({
    name: "IndexNow daily submit",
    hourUTC: 9,
    minuteUTC: 40,
    fn: async () => {
      if (!process.env.INDEXNOW_KEY) return;
      const since = new Date(Date.now() - 26 * 3600_000).toISOString().replace("T", " ").slice(0, 19);
      // datetime() makes both 'YYYY-MM-DD HH:MM:SS' and ISO 'YYYY-MM-DDTHH:MM:SS' rows compare correctly
      const changed = db.prepare(
        `SELECT id, title, company FROM jobs
         WHERE datetime(created_at) >= datetime(?) OR datetime(updated_at) >= datetime(?)
         LIMIT 10000`
      ).all(since, since) as { id: number; title: string; company: string }[];
      const urls = [
        `${DOMAIN}/`, `${DOMAIN}/jobs`, `${DOMAIN}/llms.txt`,
        ...Object.keys(ROUTE_PAGES).map((s) => `${DOMAIN}/cdl-jobs/${s}`),
        ...Object.keys(EQUIPMENT_PAGES).map((s) => `${DOMAIN}/cdl-jobs/${s}`),
        ...[...STATE_PAGES].map((s) => `${DOMAIN}/cdl-jobs/${s}`),
        ...changed.map((j) => `${DOMAIN}/jobs/${toJobSlug(j.id, j.title ?? "", j.company ?? "")}`),
      ];
      await submitIndexNow(urls);
    },
  });
}
