/**
 * Shows how many existing analytics_events rows would be flagged as bot
 * traffic by the same BOT_UA_PATTERN that /api/track now applies going
 * forward (see server/index.ts), and — only with --apply — actually sets
 * excluded_reason='bot' on those rows so historical reporting (which
 * otherwise only reflects traffic captured after this shipped) also
 * excludes them.
 *
 * Read-only by default:
 *   npx tsx server/backfillBotFlag.ts            # just prints counts
 *   npx tsx server/backfillBotFlag.ts --apply     # actually updates rows
 *
 * This never deletes anything — excluded_reason='bot' only removes a row
 * from the admin's read-side aggregates (see the `excluded_reason IS NULL`
 * filters in server/index.ts), the row itself stays in the table either way.
 *
 * This can only ever catch the user-agent side of the exclusion (bots), not
 * the admin-IP side: the admin_ips ignore list only exists going forward
 * from whenever Nik is next signed in, and no visitor IP was ever stored on
 * past rows (by design) to check against it retroactively. So this also
 * can't identify Nik's own past visits — nothing distinguished them from
 * anyone else's in stored data before this shipped.
 */
import { db } from "./db.js";

const BOT_UA_PATTERN = /bot|crawl|spider|slurp|headless|phantom|playwright|puppeteer|selenium|lighthouse|pingdom|uptimerobot|facebookexternalhit|bingpreview|ahrefsbot|semrushbot|mj12bot|dotbot|curl\/|wget\/|python-requests|go-http-client|axios\/|node-fetch/i;

const apply = process.argv.includes("--apply");

const rows = db.prepare(
  `SELECT id, user_agent FROM analytics_events WHERE excluded_reason IS NULL`
).all() as { id: number; user_agent: string | null }[];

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
  `find Nik's own past visits — those aren't distinguishable from any other visit in stored data, and the admin-IP ` +
  `exclusion only applies to traffic from here forward.`
);

if (apply) {
  const update = db.prepare(`UPDATE analytics_events SET excluded_reason = 'bot' WHERE id = ?`);
  const tx = db.transaction((ids: number[]) => { for (const id of ids) update.run(id); });
  tx(toFlag.map((r) => r.id));
  console.log(`\nApplied: flagged ${toFlag.length} row(s) as excluded_reason='bot'. No rows were deleted.`);
} else {
  console.log(`\nDry run only — nothing changed. Re-run with --apply to actually flag these rows.`);
}
