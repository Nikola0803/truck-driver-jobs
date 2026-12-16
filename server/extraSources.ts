/**
 * Extra job sources and the off-topic cleanup.
 *
 * Kept out of index.ts on purpose: index.ts is being reworked in other PRs,
 * so this file only needs one line there (registerExtraSources(...)).
 *
 * Env vars (all optional; a source without its key is skipped):
 *   JOB_FEEDS           CPC publisher XML feeds (Talroo, Talent.com, Appcast...), see scrapers/xmlfeed.ts
 *   JOOBLE_API_KEY      Jooble REST API key
 *   JOBDATALAKE_NIGHTLY=1   also run JobDataLake every night (needs JOBDATALAKE_API_KEY)
 *   SERPAPI_NIGHTLY=1       also run SerpApi Google Jobs every night (needs SERPAPI_KEY; uses ~12 searches a night)
 */
import type Database from "better-sqlite3";
import { registerScheduledTask } from "./scheduler.js";
import type { ScrapedJob } from "./scrapers/types.js";
import { isTruckingTitle } from "./scrapers/relevance.js";
import { fetchXmlFeedJobs, parseFeedConfig } from "./scrapers/xmlfeed.js";
import { fetchJoobleJobs } from "./scrapers/jooble.js";
import { fetchJobDataLakeJobs } from "./scrapers/jobdatalake.js";
import { fetchSerpApiJobs } from "./scrapers/serpapi.js";

type Upsert = (jobs: ScrapedJob[]) => { inserted: number; updated: number };

/**
 * Mark aggregated jobs whose titles are not driving jobs as inactive.
 * Manual posts (is_aggregated = 0) are never touched.
 */
export function deactivateOffTopicJobs(db: Database.Database): number {
  const rows = db.prepare(
    "SELECT id, title FROM jobs WHERE status = 'active' AND COALESCE(is_aggregated, 0) = 1"
  ).all() as { id: number; title: string }[];
  const offTopic = rows.filter((r) => !isTruckingTitle(r.title));
  if (!offTopic.length) return 0;
  const stmt = db.prepare("UPDATE jobs SET status = 'inactive', updated_at = datetime('now') WHERE id = ?");
  db.transaction((ids: number[]) => { for (const id of ids) stmt.run(id); })(offTopic.map((r) => r.id));
  console.log(
    `[Relevance] Marked ${offTopic.length} off-topic job(s) inactive, e.g. ${offTopic.slice(0, 3).map((r) => `"${r.title}"`).join(", ")}`
  );
  return offTopic.length;
}

export function registerExtraSources(opts: { db: Database.Database; upsertJobs: Upsert }): void {
  const { db, upsertJobs } = opts;

  // Clean up once at startup so the first deploy removes what is already live.
  try { deactivateOffTopicJobs(db); } catch (e) { console.warn("[Relevance] startup cleanup failed:", e); }

  registerScheduledTask({
    name: "CPC XML feeds nightly import",
    hourUTC: 5,
    minuteUTC: 0,
    fn: async () => {
      const feeds = parseFeedConfig(process.env.JOB_FEEDS);
      if (!feeds.length) { console.log("[Feeds] JOB_FEEDS not set — skipping"); return; }
      for (const feed of feeds) {
        try {
          const jobs = await fetchXmlFeedJobs(feed);
          const { inserted, updated } = upsertJobs(jobs);
          console.log(`[Auto/Feeds/${feed.name}] ${jobs.length} kept — ${inserted} new, ${updated} updated`);
        } catch (e) { console.warn(`[Auto/Feeds/${feed.name}] Failed:`, e); }
      }
    },
  });

  registerScheduledTask({
    name: "Jooble nightly import",
    hourUTC: 5,
    minuteUTC: 30,
    fn: async () => {
      const key = process.env.JOOBLE_API_KEY;
      if (!key) { console.log("[Jooble] JOOBLE_API_KEY not set — skipping"); return; }
      const jobs = await fetchJoobleJobs(key);
      const { inserted, updated } = upsertJobs(jobs);
      console.log(`[Auto/Jooble] ${jobs.length} kept — ${inserted} new, ${updated} updated`);
    },
  });

  registerScheduledTask({
    name: "JobDataLake nightly import",
    hourUTC: 8,
    minuteUTC: 45,
    fn: async () => {
      const key = process.env.JOBDATALAKE_API_KEY;
      if (!key || process.env.JOBDATALAKE_NIGHTLY !== "1") return;
      const jobs = await fetchJobDataLakeJobs(key);
      const { inserted, updated } = upsertJobs(jobs);
      console.log(`[Auto/JobDataLake] ${jobs.length} kept — ${inserted} new, ${updated} updated`);
    },
  });

  registerScheduledTask({
    name: "SerpApi nightly import",
    hourUTC: 9,
    minuteUTC: 5,
    fn: async () => {
      const key = process.env.SERPAPI_KEY;
      if (!key || process.env.SERPAPI_NIGHTLY !== "1") return;
      const jobs = await fetchSerpApiJobs(key);
      const { inserted, updated } = upsertJobs(jobs);
      console.log(`[Auto/SerpApi] ${jobs.length} kept — ${inserted} new, ${updated} updated`);
    },
  });

  // After every nightly import has run (last one 09:05 UTC)
  registerScheduledTask({
    name: "Off-topic job cleanup",
    hourUTC: 9,
    minuteUTC: 20,
    fn: async () => { deactivateOffTopicJobs(db); },
  });
}
