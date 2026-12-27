/**
 * Run once to fix existing jobs after the detectCategory() rewrite:
 *   npm run db:recategorize-jobs
 *
 * The old detectCategory() scanned the full description for category
 * keywords, so a real CDL driving ad whose body happened to mention
 * "dispatch", "safety" or "maintenance" (extremely common trucking-ad
 * phrases) got tagged as an office category instead of "CDL Driving".
 * This re-runs the fixed, title-only detectCategory() over every job
 * already in the database and updates any row whose category changes.
 */
import { db } from "./db.js";
import { detectCategory } from "./jobStore.js";

const rows = db.prepare("SELECT id, title, category FROM jobs").all() as {
  id: number;
  title: string;
  category: string | null;
}[];

const update = db.prepare("UPDATE jobs SET category = ? WHERE id = ?");

let changed = 0;
db.transaction(() => {
  for (const row of rows) {
    const next = detectCategory(row.title ?? "");
    if (next !== (row.category ?? "CDL Driving")) {
      update.run(next, row.id);
      changed++;
    }
  }
})();

console.log(`✅ Recategorized ${changed} of ${rows.length} jobs.`);
