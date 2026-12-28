import Database from "better-sqlite3";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DATA_DIR can be overridden by env var — point to a persistent volume on your VPS
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "data");
const DB_PATH = path.join(DATA_DIR, "app.db");

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(DB_PATH);

// Performance pragmas
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// ── Schema ──────────────────────────────────────────────────────────────

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         TEXT PRIMARY KEY,
    email      TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS profiles (
    id                   TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    full_name            TEXT,
    phone                TEXT,
    has_cdl              INTEGER DEFAULT 1,
    cdl_state            TEXT,
    experience           TEXT,
    endorsement_type     TEXT,
    driver_type          TEXT DEFAULT 'company_driver',
    preferred_route      TEXT,
    preferred_equipment  TEXT,
    home_time_preference TEXT,
    min_pay_expectation  TEXT,
    is_admin             INTEGER DEFAULT 0,
    updated_at           TEXT DEFAULT (datetime('now')),
    created_at           TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS jobs (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    title               TEXT NOT NULL,
    company             TEXT NOT NULL,
    location            TEXT NOT NULL,
    city                TEXT,
    state               TEXT,
    route_type          TEXT,
    equipment           TEXT,
    experience_required TEXT,
    truck_info          TEXT,
    pay_rate            TEXT,
    pay_period          TEXT,
    home_time           TEXT,
    description         TEXT,
    benefits            TEXT DEFAULT '[]',
    requirements        TEXT DEFAULT '[]',
    featured            INTEGER DEFAULT 0,
    badge               TEXT,
    status              TEXT DEFAULT 'active',
    created_at          TEXT DEFAULT (datetime('now')),
    updated_at          TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_jobs_status   ON jobs (status);
  CREATE INDEX IF NOT EXISTS idx_jobs_featured ON jobs (featured);
  CREATE INDEX IF NOT EXISTS idx_jobs_state    ON jobs (state);

  CREATE TABLE IF NOT EXISTS saved_jobs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id     INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, job_id)
  );

  CREATE TABLE IF NOT EXISTS applications (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,
    job_id     INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
    cdl_class  TEXT,
    experience TEXT,
    message    TEXT,
    status     TEXT DEFAULT 'pending',
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS campaigns (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    status       TEXT DEFAULT 'active',
    job_type     TEXT,
    duration_days INTEGER DEFAULT 30,
    description  TEXT,
    benefits     TEXT DEFAULT '[]',
    locations    TEXT DEFAULT '[]',
    cta          TEXT,
    created_at   TEXT DEFAULT (datetime('now')),
    updated_at   TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS content_templates (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id       INTEGER REFERENCES campaigns(id) ON DELETE CASCADE,
    type              TEXT NOT NULL,
    content           TEXT NOT NULL,
    variant_index     INTEGER DEFAULT 1,
    used              INTEGER DEFAULT 0,
    performance_score INTEGER DEFAULT 0,
    created_at        TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS recruitment_groups (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    name             TEXT NOT NULL,
    platform         TEXT DEFAULT 'facebook',
    url              TEXT,
    fb_group_id      TEXT,
    post_method      TEXT DEFAULT 'manual',
    members_count    INTEGER DEFAULT 0,
    category         TEXT,
    state            TEXT,
    priority         TEXT DEFAULT 'medium',
    status           TEXT DEFAULT 'active',
    notes            TEXT,
    posts_count      INTEGER DEFAULT 0,
    last_post_status TEXT,
    last_post_error  TEXT,
    last_posted_at   TEXT,
    created_at       TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS queued_posts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id  INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
    group_id     INTEGER REFERENCES recruitment_groups(id) ON DELETE SET NULL,
    template_id  INTEGER REFERENCES content_templates(id) ON DELETE SET NULL,
    headline     TEXT,
    description  TEXT,
    content      TEXT,
    status       TEXT DEFAULT 'pending',
    scheduled_at TEXT DEFAULT (datetime('now')),
    published_at TEXT,
    created_at   TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS published_posts (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    queued_post_id INTEGER REFERENCES queued_posts(id),
    campaign_id    INTEGER REFERENCES campaigns(id),
    group_id       INTEGER REFERENCES recruitment_groups(id),
    content        TEXT,
    posted_at      TEXT,
    method         TEXT DEFAULT 'manual',
    created_at     TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS blog_posts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    slug         TEXT UNIQUE NOT NULL,
    title        TEXT NOT NULL,
    content      TEXT,
    excerpt      TEXT,
    category     TEXT,
    read_time    TEXT,
    published_at TEXT,
    image_url    TEXT,
    status       TEXT DEFAULT 'published',
    created_at   TEXT DEFAULT (datetime('now')),
    updated_at   TEXT DEFAULT (datetime('now'))
  );

  -- Per-page SEO metadata (title/description/OG image), keyed by site + path.
  -- truckdriverjobs.co's own pages don't use this yet (its "SEO Pages" admin
  -- screen is about programmatic job-landing pages, driven by job data, not
  -- hand-edited metadata) — this exists for fleetsentry.co, whose static
  -- marketing pages currently all share one hardcoded <title>/<meta>.
  CREATE TABLE IF NOT EXISTS seo_meta (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    site        TEXT NOT NULL DEFAULT 'tdj',
    path        TEXT NOT NULL,
    title       TEXT,
    description TEXT,
    og_image    TEXT,
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now')),
    UNIQUE (site, path)
  );

  CREATE TABLE IF NOT EXISTS leads (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name        TEXT NOT NULL,
    email            TEXT NOT NULL,
    phone            TEXT NOT NULL,
    cdl_class        TEXT DEFAULT 'A',
    experience       TEXT,
    endorsements     TEXT DEFAULT '[]',
    route_type       TEXT,
    equipment        TEXT,
    home_time        TEXT,
    min_pay          TEXT,
    states           TEXT DEFAULT '[]',
    matched_job_ids  TEXT DEFAULT '[]',
    applied_job_ids  TEXT DEFAULT '[]',
    applied_at       TEXT,
    status           TEXT DEFAULT 'new',
    source           TEXT DEFAULT 'ai_match',
    notes            TEXT,
    created_at       TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_leads_email      ON leads (email);
  CREATE INDEX IF NOT EXISTS idx_leads_status     ON leads (status);
  CREATE INDEX IF NOT EXISTS idx_leads_created_at ON leads (created_at);

  CREATE TABLE IF NOT EXISTS analytics_events (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type   TEXT NOT NULL,
    session_id   TEXT,
    path         TEXT,
    referrer     TEXT,
    referrer_domain TEXT,
    utm_source   TEXT,
    utm_medium   TEXT,
    utm_campaign TEXT,
    user_agent   TEXT,
    metadata     TEXT DEFAULT '{}',
    site         TEXT DEFAULT 'tdj',
    created_at   TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_analytics_event_type  ON analytics_events (event_type);
  CREATE INDEX IF NOT EXISTS idx_analytics_session     ON analytics_events (session_id);
  CREATE INDEX IF NOT EXISTS idx_analytics_created_at  ON analytics_events (created_at);

  -- IPs (actually ipMatchKey() values — see server/index.ts: an IPv4
  -- address as-is, or just an IPv6 address's /64 network prefix, never one
  -- device's full IPv6) seen on an authenticated admin request, refreshed
  -- on every one (see requireAdmin) so this always reflects wherever an
  -- admin is currently signed in from. Used only to exclude matching visits
  -- from analytics (see excluded_reason below) — never exposed through the
  -- generic /api/:table API (not in ALLOWED_TABLES) or any response body.
  -- Not the same thing as storing a visitor's IP: this table only ever
  -- holds keys an admin session itself was seen on.
  CREATE TABLE IF NOT EXISTS admin_ips (
    ip        TEXT PRIMARY KEY,
    last_seen TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_admin_ips_last_seen ON admin_ips (last_seen);

  CREATE TABLE IF NOT EXISTS job_alerts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    email            TEXT NOT NULL,
    route_type       TEXT,
    equipment        TEXT,
    state            TEXT,
    home_time        TEXT,
    min_pay          TEXT,
    confirmed        INTEGER DEFAULT 1,
    last_sent_at     TEXT,
    created_at       TEXT DEFAULT (datetime('now')),
    UNIQUE(email, route_type, equipment, state)
  );

  CREATE INDEX IF NOT EXISTS idx_job_alerts_email ON job_alerts (email);

  CREATE TABLE IF NOT EXISTS service_providers (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    category     TEXT NOT NULL,
    description  TEXT,
    website_url  TEXT,
    logo_url     TEXT,
    city         TEXT,
    state        TEXT,
    featured     INTEGER DEFAULT 0,
    status       TEXT DEFAULT 'active',
    created_at   TEXT DEFAULT (datetime('now')),
    updated_at   TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_service_providers_category ON service_providers (category);
  CREATE INDEX IF NOT EXISTS idx_service_providers_status   ON service_providers (status);

  -- A visitor "looking for a service" lead (e.g. "need ELD Support").
  -- status flow: pending (just submitted, unverified) -> approved (verified
  -- real, kept as an exclusive lead for the site owner to work first) ->
  -- unlocked (released, shown anonymized on /directory for other providers)
  -- or -> rejected (spam/scam).
  CREATE TABLE IF NOT EXISTS service_requests (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    email        TEXT,
    phone        TEXT NOT NULL,
    category     TEXT NOT NULL,
    description  TEXT,
    city         TEXT,
    state        TEXT,
    status       TEXT DEFAULT 'pending',
    admin_notes  TEXT,
    created_at   TEXT DEFAULT (datetime('now')),
    updated_at   TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_service_requests_status ON service_requests (status);

  -- Business CRM: enquiries/support/press/partner contacts, separate from the
  -- driver-recruitment "leads" table above. "site" is forward-looking — it
  -- lets this same table serve more than one property once other sites are
  -- wired into this admin; for now every row is 'tdj'.
  CREATE TABLE IF NOT EXISTS business_contacts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    email        TEXT,
    phone        TEXT,
    company      TEXT,
    type         TEXT DEFAULT 'enquiry',
    channel      TEXT,
    status       TEXT DEFAULT 'new',
    message      TEXT,
    notes        TEXT,
    site         TEXT DEFAULT 'tdj',
    created_at   TEXT DEFAULT (datetime('now')),
    updated_at   TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_business_contacts_status ON business_contacts (status);
  CREATE INDEX IF NOT EXISTS idx_business_contacts_type   ON business_contacts (type);
  CREATE INDEX IF NOT EXISTS idx_business_contacts_site   ON business_contacts (site);

  -- Ad spend + cold email campaign tracking. Rollup counters (sent/replies/
  -- leads/spend) are updated by hand for now; per-send event logging can be
  -- added later if we wire up a sending provider.
  CREATE TABLE IF NOT EXISTS outreach_campaigns (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    name           TEXT NOT NULL,
    channel        TEXT NOT NULL,
    platform       TEXT,
    status         TEXT DEFAULT 'draft',
    budget_cents   INTEGER DEFAULT 0,
    spend_cents    INTEGER DEFAULT 0,
    sent_count     INTEGER DEFAULT 0,
    reply_count    INTEGER DEFAULT 0,
    lead_count     INTEGER DEFAULT 0,
    started_at     TEXT,
    ended_at       TEXT,
    notes          TEXT,
    site           TEXT DEFAULT 'tdj',
    created_at     TEXT DEFAULT (datetime('now')),
    updated_at     TEXT DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_outreach_campaigns_channel ON outreach_campaigns (channel);
  CREATE INDEX IF NOT EXISTS idx_outreach_campaigns_status  ON outreach_campaigns (status);
  CREATE INDEX IF NOT EXISTS idx_outreach_campaigns_site    ON outreach_campaigns (site);
`);

// ── Migrations: add columns that may not exist yet ──────────────────────
const migrations = [
  `ALTER TABLE jobs ADD COLUMN source_url TEXT`,
  `ALTER TABLE jobs ADD COLUMN source_carrier TEXT`,
  `ALTER TABLE jobs ADD COLUMN is_aggregated INTEGER DEFAULT 0`,
  `ALTER TABLE jobs ADD COLUMN external_apply_url TEXT`,
  `ALTER TABLE jobs ADD COLUMN scraped_at TEXT`,
  `ALTER TABLE jobs ADD COLUMN dedupe_key TEXT`,
  `ALTER TABLE applications ADD COLUMN applicant_name TEXT`,
  `ALTER TABLE applications ADD COLUMN applicant_email TEXT`,
  `ALTER TABLE applications ADD COLUMN applicant_phone TEXT`,
  `ALTER TABLE applications ADD COLUMN consent_given INTEGER DEFAULT 0`,
  `ALTER TABLE applications ADD COLUMN has_cdl INTEGER`,
  // Driver preference fields collected by the Quick Apply form, so a lead's
  // interests (not just contact info) are captured for prioritizing and
  // for matching them against other jobs later.
  `ALTER TABLE applications ADD COLUMN cdl_state TEXT`,
  `ALTER TABLE applications ADD COLUMN endorsements TEXT`,
  `ALTER TABLE applications ADD COLUMN preferred_route TEXT`,
  `ALTER TABLE applications ADD COLUMN preferred_equipment TEXT`,
  `ALTER TABLE applications ADD COLUMN home_time_preference TEXT`,
  `ALTER TABLE applications ADD COLUMN min_pay_expectation TEXT`,
  // The admin's Applications tab updates both of these (status change, "Add
  // Note") but neither column existed, so every such update was silently
  // dropped by the generic PATCH route's column allowlist (see server/index.ts
  // checkColumn) — it 400'd and the client never checked the response.
  `ALTER TABLE applications ADD COLUMN notes TEXT`,
  `ALTER TABLE applications ADD COLUMN updated_at TEXT`,
  `ALTER TABLE blog_posts ADD COLUMN featured INTEGER DEFAULT 0`,
  `ALTER TABLE blog_posts ADD COLUMN meta_description TEXT`,
  // Profile columns — may be missing in older production databases
  `ALTER TABLE profiles ADD COLUMN is_admin INTEGER DEFAULT 0`,
  `ALTER TABLE profiles ADD COLUMN driver_type TEXT`,
  `ALTER TABLE profiles ADD COLUMN has_cdl INTEGER DEFAULT 1`,
  `ALTER TABLE profiles ADD COLUMN cdl_state TEXT`,
  `ALTER TABLE profiles ADD COLUMN experience TEXT`,
  `ALTER TABLE profiles ADD COLUMN endorsement_type TEXT`,
  `ALTER TABLE profiles ADD COLUMN preferred_route TEXT`,
  `ALTER TABLE profiles ADD COLUMN preferred_equipment TEXT`,
  `ALTER TABLE profiles ADD COLUMN home_time_preference TEXT`,
  `ALTER TABLE profiles ADD COLUMN min_pay_expectation TEXT`,
  `ALTER TABLE jobs ADD COLUMN category TEXT`,
  `ALTER TABLE jobs ADD COLUMN cdl_class TEXT`,
  // Visitor geography for the analytics Map tab. Looked up locally from the
  // request IP via geoip-lite (no outbound call, no third-party service) and
  // written once at ingest time in /api/track — the raw IP itself is never
  // stored.
  `ALTER TABLE analytics_events ADD COLUMN country TEXT`,
  `ALTER TABLE analytics_events ADD COLUMN region TEXT`,
  `ALTER TABLE analytics_events ADD COLUMN city TEXT`,
  // Forward-looking, like business_contacts.site / outreach_campaigns.site:
  // lets Goals/Map (and this table generally) be filtered per-property once
  // more than one site reports into this admin. Every existing + default row
  // is 'tdj'.
  `ALTER TABLE analytics_events ADD COLUMN site TEXT DEFAULT 'tdj'`,
  // Links a submitted enquiry back to the analytics_events rows from the same
  // browser session (src/lib/analytics.ts's sessionStorage-based session id,
  // sent by the submitting form), so the admin can show what a specific lead
  // actually browsed — not just the form they filled in. Null for contacts
  // added manually in the admin, or submitted before this column existed.
  `ALTER TABLE business_contacts ADD COLUMN session_id TEXT`,
  // Set at ingest time in /api/track to 'bot' (user-agent matched
  // BOT_UA_PATTERN — known crawlers/headless/automation tooling) or
  // 'admin_ip' (request IP matched the admin_ips ignore list), else left
  // NULL. Rows are kept, never deleted, just excluded from the admin's
  // read-side aggregates (WHERE excluded_reason IS NULL) by default — since
  // neither check catches everything (a UA can be spoofed; an admin IP
  // match only covers devices on the same network the admin last signed in
  // from).
  `ALTER TABLE analytics_events ADD COLUMN excluded_reason TEXT`,
  // Which site a blog post belongs to — 'tdj' (truckdriverjobs.co) or 'eld'
  // (fleetsentry.co). Existing rows predate this column, so they default to
  // 'tdj', correctly: every post ever written through this admin so far was
  // truckdriverjobs.co's.
  `ALTER TABLE blog_posts ADD COLUMN site TEXT DEFAULT 'tdj'`,
];

for (const sql of migrations) {
  try {
    db.exec(sql);
  } catch (e: any) {
    // "duplicate column" means the migration already ran; anything else is a real problem
    if (!/duplicate column/i.test(String(e?.message))) console.error(`[db] Migration failed: ${sql}`, e);
  }
}

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_jobs_dedupe_key ON jobs (dedupe_key);
  CREATE INDEX IF NOT EXISTS idx_jobs_scraped_at ON jobs (scraped_at);
  CREATE INDEX IF NOT EXISTS idx_analytics_country ON analytics_events (country);
  CREATE INDEX IF NOT EXISTS idx_analytics_site ON analytics_events (site);
  CREATE INDEX IF NOT EXISTS idx_business_contacts_session_id ON business_contacts (session_id);
  CREATE INDEX IF NOT EXISTS idx_analytics_session_id ON analytics_events (session_id);
  CREATE INDEX IF NOT EXISTS idx_analytics_excluded_reason ON analytics_events (excluded_reason);
  CREATE INDEX IF NOT EXISTS idx_blog_posts_site ON blog_posts (site);
`);

// ── JSON field helpers ───────────────────────────────────────────────────

// Tables and their JSON columns (stored as TEXT in SQLite)
const JSON_COLS: Record<string, string[]> = {
  jobs: ["benefits", "requirements"],
  campaigns: ["benefits", "locations"],
  profiles: [],
  applications: ["endorsements"],
};

// Boolean columns stored as 0/1
const BOOL_COLS: Record<string, string[]> = {
  jobs: ["featured"],
  profiles: ["has_cdl", "is_admin"],
  content_templates: ["used"],
  service_providers: ["featured"],
  applications: ["has_cdl", "consent_given"],
};

export function parseRow(table: string, row: Record<string, any>): Record<string, any> {
  if (!row) return row;
  const out = { ...row };
  for (const col of JSON_COLS[table] ?? []) {
    if (typeof out[col] === "string") {
      try { out[col] = JSON.parse(out[col]); } catch { out[col] = []; }
    }
  }
  for (const col of BOOL_COLS[table] ?? []) {
    // Preserve null/undefined as-is (e.g. applications.has_cdl on rows where
    // it was never asked) — coercing it to false made "not asked" look like
    // a real "no" answer to every reader of this column.
    if (col in out && out[col] !== null && out[col] !== undefined) {
      out[col] = out[col] === 1 || out[col] === true;
    }
  }
  return out;
}

export function stringifyRow(table: string, row: Record<string, any>): Record<string, any> {
  const out = { ...row };
  for (const col of JSON_COLS[table] ?? []) {
    if (Array.isArray(out[col]) || (out[col] && typeof out[col] === "object")) {
      out[col] = JSON.stringify(out[col]);
    }
  }
  for (const col of BOOL_COLS[table] ?? []) {
    if (col in out && typeof out[col] === "boolean") {
      out[col] = out[col] ? 1 : 0;
    }
  }
  return out;
}

// Known FK relationships for JOIN support
// format: { table: { fk_column: referenced_table } }
export const FK_MAP: Record<string, Record<string, string>> = {
  queued_posts: { campaign_id: "campaigns", group_id: "recruitment_groups", template_id: "content_templates" },
  content_templates: { campaign_id: "campaigns" },
  applications: { user_id: "users", job_id: "jobs" },
  saved_jobs: { user_id: "users", job_id: "jobs" },
  published_posts: { campaign_id: "campaigns", group_id: "recruitment_groups", queued_post_id: "queued_posts" },
  profiles: { id: "users" },
};
