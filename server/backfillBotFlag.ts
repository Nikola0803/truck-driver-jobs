/**
 * Shows how many existing analytics_events rows would be flagged as bot
 * traffic by the same BOT_UA_PATTERN that /api/track now applies going
 * forward (see server/index.ts), and — only with --apply — actually sets
 * is_bot=1 on those rows so historical reporting (which otherwise only
 * reflects traffic captured after this shipped) also excludes them.
 *
 * Read-only by default:
 *   npx tsx server/backfillBotFlag.ts            # just prints counts
 *   npx tsx server/backfillBotFlag.ts --apply     # actually updates rows
 *
 * This never deletes anything — is_bot=1 only removes a row from the admin's
 * read-side aggregates (see the `AND is_bot = 0` filters in server/index.ts),
 * the row itself stays in the table either way. It also can't identify a
 * signed-in admin's past visits retroactively: before this change there was
 * nothing distinguishing an admin's browsing from anyone else's in the
 * stored rows, by design (no visitor IPs are stored) — admin exclusion only
 * takes effect from here forward.
 */
import { db } from "./db.js";

const BOT_UA_PATTERN = /bot|crawl|spider|slurp|headless|phantom|playwright|puppeteer|selenium|lighthouse|pingdom|uptimerobot|facebookexternalhit|bingpreview|ahrefsbot|semrushbot|mj12bot|dotbot|curl\/|wget\/|python-requests|go-http-client|axios\/|node-fetch/i;

const apply = process.argv.includes("--apply");

const rows = db.prepare(
  `SELECT id, user_agent, is_bot FROM analytics_events WHERE is_bot = 0 OR is_bot IS NULL`
).all() as { id: number; user_agent: string | null; is_bot: number | null }[];

const toFlag = rows.filter((r) => r.user_agent && BOT_UA_PATTERN.test(r.user_agent));

const byUa = new Map<string, number>();
for (const r of toFlag) {
  const ua = r.user_agent ?? "(none)";
  byUa.set(ua, (byUa.get(ua) ?? 0) + 1);
}

const totalRows = (db.prepare(`SELECT COUNT(*) as c FROM analytics_events`).get() as { c: number }).c;

console.log(`Total analytics_events rows: ${totalRows}`);
console.log(`Rows matching the bot user-agent pattern: ${toFlag.length} (${totalRows ? ((toFlag.length / totalRows) * 100).toFixed(1) : 0}%)`);
console.log(`\nBy user-agent:`);
for (const [ua, count] of [...byUa.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${count.toString().padStart(6)}  ${ua}`);
}
console.log(
  `\nThis only catches user-agents that identify themselves as a bot/crawler/headless browser — it won't catch a bot ` +
  `that spoofs a normal browser UA, so the real bot share of past traffic is likely higher than this. It also can't ` +
  `find Nik's own past visits — those aren't distinguishable from any other visit in stored data.`
);

if (apply) {
  const update = db.prepare(`UPDATE analytics_events SET is_bot = 1 WHERE id = ?`);
  const tx = db.transaction((ids: number[]) => { for (const id of ids) update.run(id); });
  tx(toFlag.map((r) => r.id));
  console.log(`\nApplied: flagged ${toFlag.length} row(s) as is_bot=1. No rows were deleted.`);
} else {
  console.log(`\nDry run only — nothing changed. Re-run with --apply to actually flag these rows.`);
}
