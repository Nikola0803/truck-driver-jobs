/**
 * Single place where scraped / imported jobs are written to the database.
 *
 * Every scraper, the admin import button, the nightly schedule and the
 * startup scrape all go through upsertJobs(), so they share one duplicate
 * rule and one set of update rules.
 */
import { db } from "./db.js";
import type { ScrapedJob } from "./scrapers/types.js";

/** How long an aggregated job may go unseen by every scraper before it is expired. */
export const STALE_AFTER_DAYS = 14;

/** Lowercase, trim and collapse whitespace so "OTR  Driver " and "otr driver" match. */
function normalize(value: unknown): string {
  return String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * The duplicate key for a job: title + company + location, normalized.
 * Source URLs are not used because carrier scrapes share one careers-page URL
 * for every job, and aggregator links often carry tracking parameters.
 */
export function jobDedupeKey(job: { title?: unknown; company?: unknown; location?: unknown }): string {
  return [normalize(job.title), normalize(job.company), normalize(job.location)].join("|");
}

function toText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s ? s : null;
}

function toJsonList(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const list = value.map((v) => String(v ?? "").trim()).filter(Boolean);
  return list.length ? JSON.stringify(list) : null;
}

const findByKey = db.prepare(
  "SELECT id, is_aggregated FROM jobs WHERE dedupe_key = ? ORDER BY is_aggregated ASC, id ASC"
);

// Category is worked out from the TITLE only — not the description. A real
// CDL driving ad's body almost always contains words like "dispatch" ("no
// forced dispatch"), "safety" ("safety incentive program") or "maintenance"
// ("24/7 maintenance support"), which used to make the whole post get
// miscategorized as an office role even though it's clearly a driving job.
// Real office postings (dispatcher, mechanic, safety manager, ...) always
// say so in the title, so title-only matching fixes the false positives
// without losing real office listings.
export function detectCategory(title: string, _description?: string | null): string {
  const t = title.toLowerCase();
  // A driving job title wins outright, even if it also contains an office
  // word (e.g. "CDL-A Driver / Dispatcher Hybrid").
  if (/\bdriver|\bcdl\b|owner[\s-]?operator|\btrucker\b|\botr\b/.test(t)) return "CDL Driving";
  if (/dispatch|load planner|freight broker|logistics coordinator|logistics manager|load board|carrier relations/.test(t)) return "Dispatch";
  if (/diesel mechanic|fleet mechanic|fleet technician|lube tech|service tech|preventive maintenance|pm tech|heavy truck tech|trailer mechanic/.test(t)) return "Maintenance";
  if (/eld|electronic log|telematics|fleet tech|onboard computer|qualcomm|omnitracs/.test(t)) return "ELD & Telematics";
  if (/safety manager|safety director|dot compliance|compliance officer|driver trainer|driver recruiter|safety coordinator|risk manager|safety specialist/.test(t)) return "Safety & Compliance";
  if (/terminal manager|fleet manager|operations manager|operations coordinator|transportation manager|warehouse manager/.test(t)) return "Operations";
  return "CDL Driving";
}

export function detectCdlClass(title: string, description?: string | null): string {
  const t = (title + " " + (description ?? "")).toLowerCase();
  if (/cdl[\s-]?a\b|class a\b|class-a/.test(t)) return "A";
  if (/cdl[\s-]?b\b|class b\b|class-b/.test(t)) return "B";
  if (/cdl[\s-]?c\b|class c\b|class-c/.test(t)) return "C";
  if (/no cdl|non-cdl|cdl not required|cdl preferred/.test(t)) return "Non-CDL";
  if (/cdl/.test(t)) return "A"; // default CDL mention means Class A
  return "Non-CDL";
}

const insertJob = db.prepare(`
  INSERT INTO jobs (
    title, company, location, city, state, route_type, equipment, experience_required,
    home_time, description, pay_rate, pay_period, benefits, requirements,
    source_url, source_carrier, external_apply_url,
    is_aggregated, scraped_at, status, dedupe_key, category, cdl_class, created_at, updated_at
  ) VALUES (
    @title, @company, @location, @city, @state, @route_type, @equipment, @experience_required,
    @home_time, @description, @pay_rate, @pay_period, @benefits, @requirements,
    @source_url, @source_carrier, @external_apply_url,
    1, @now, 'active', @dedupe_key, @category, @cdl_class, @now, @now
  )
`);

// On re-scrape: refresh what the source owns, never wipe a field with an empty
// value, and only re-open jobs that were auto-expired. A job you marked
// "paused" or "filled" in admin keeps that status.
const updateJob = db.prepare(`
  UPDATE jobs SET
    title               = @title,
    company             = @company,
    location            = @location,
    city                = COALESCE(@city, city),
    state               = COALESCE(@state, state),
    route_type          = COALESCE(@route_type, route_type),
    equipment           = COALESCE(@equipment, equipment),
    experience_required = COALESCE(@experience_required, experience_required),
    home_time           = COALESCE(@home_time, home_time),
    description         = COALESCE(@description, description),
    pay_rate            = COALESCE(@pay_rate, pay_rate),
    pay_period          = COALESCE(@pay_period, pay_period),
    benefits            = COALESCE(@benefits, benefits),
    requirements        = COALESCE(@requirements, requirements),
    source_url          = COALESCE(@source_url, source_url),
    source_carrier      = COALESCE(@source_carrier, source_carrier),
    external_apply_url  = COALESCE(@external_apply_url, external_apply_url),
    category            = @category,
    cdl_class           = @cdl_class,
    status              = CASE WHEN status IN ('active', 'inactive') THEN 'active' ELSE status END,
    scraped_at          = @now,
    updated_at          = @now
  WHERE id = @id AND is_aggregated = 1
`);

export type UpsertResult = { inserted: number; updated: number; skipped: number };

const upsertMany = db.transaction((jobs: ScrapedJob[]): UpsertResult => {
  let inserted = 0, updated = 0, skipped = 0;
  const now = new Date().toISOString();

  for (const job of jobs) {
    const title = toText(job?.title);
    const company = toText(job?.company);
    const location = toText(job?.location);
    if (!title || !company || !location) { skipped++; continue; }

    const dedupe_key = jobDedupeKey({ title, company, location });
    const params = {
      title,
      company,
      location,
      city: toText(job.city),
      state: toText(job.state),
      route_type: toText(job.route_type),
      equipment: toText(job.equipment),
      experience_required: toText(job.experience_required),
      home_time: toText(job.home_time),
      description: toText(job.description),
      pay_rate: toText(job.pay_rate),
      pay_period: toText(job.pay_period),
      benefits: toJsonList(job.benefits),
      requirements: toJsonList(job.requirements),
      source_url: toText(job.source_url),
      source_carrier: toText(job.source_carrier),
      external_apply_url: toText(job.external_apply_url),
      dedupe_key,
      category: detectCategory(title, toText(job.description)),
      cdl_class: detectCdlClass(title, toText(job.description)),
      now,
    };

    const matches = findByKey.all(dedupe_key) as { id: number; is_aggregated: number }[];

    // A job posted by hand always wins: never overwrite it and never add a scraped copy next to it.
    if (matches.some((m) => !m.is_aggregated)) { skipped++; continue; }

    if (matches.length) {
      updateJob.run({ ...params, id: matches[0].id });
      updated++;
    } else {
      insertJob.run({
        ...params,
        equipment: params.equipment ?? "Dry Van",
        benefits: params.benefits ?? "[]",
        requirements: params.requirements ?? "[]",
      });
      inserted++;
    }
  }

  return { inserted, updated, skipped };
});

/** Insert new jobs and refresh known ones, all in one transaction. */
export function upsertJobs(jobs: ScrapedJob[]): UpsertResult {
  if (!Array.isArray(jobs) || !jobs.length) return { inserted: 0, updated: 0, skipped: 0 };
  return upsertMany(jobs);
}

/**
 * Mark aggregated jobs inactive when no scraper has seen them for STALE_AFTER_DAYS.
 * Skips entirely if nothing at all was scraped in the last 2 days, so a scraper
 * outage (bad API key, blocked server) can't empty the site.
 */
export function expireStaleJobs(): { expired: number; skippedReason?: string } {
  const recent = db.prepare(
    "SELECT COUNT(*) AS n FROM jobs WHERE is_aggregated = 1 AND datetime(scraped_at) >= datetime('now', '-2 days')"
  ).get() as { n: number };
  if (!recent.n) return { expired: 0, skippedReason: "no jobs scraped in the last 2 days" };

  const result = db.prepare(`
    UPDATE jobs SET status = 'inactive', updated_at = ?
    WHERE is_aggregated = 1 AND status = 'active'
      AND (scraped_at IS NULL OR datetime(scraped_at) < datetime('now', ?))
  `).run(new Date().toISOString(), `-${STALE_AFTER_DAYS} days`);
  return { expired: result.changes };
}

/** Fill dedupe_key for rows saved before the column existed. Runs once per row. */
(function backfillDedupeKeys() {
  const rows = db.prepare("SELECT id, title, company, location FROM jobs WHERE dedupe_key IS NULL").all() as any[];
  if (!rows.length) return;
  const set = db.prepare("UPDATE jobs SET dedupe_key = ? WHERE id = ?");
  db.transaction(() => { for (const r of rows) set.run(jobDedupeKey(r), r.id); })();
  console.log(`[jobs] Backfilled duplicate keys for ${rows.length} jobs`);
})();

/** Keep dedupe_key in step after a job is created or edited by hand. */
export function refreshDedupeKeys(ids: Array<number | bigint>): void {
  if (!ids.length) return;
  const get = db.prepare("SELECT id, title, company, location FROM jobs WHERE id = ?");
  const set = db.prepare("UPDATE jobs SET dedupe_key = ? WHERE id = ?");
  for (const id of ids) {
    const r = get.get(id) as any;
    if (r) set.run(jobDedupeKey(r), r.id);
  }
}
