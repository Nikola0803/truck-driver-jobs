/**
 * Jooble REST API
 * https://jooble.org/api/about  (key from Jooble's request form)
 * POST https://jooble.org/api/<key>  body: { keywords, location, page }
 *
 * Set JOOBLE_API_KEY to turn it on. JOOBLE_PAGES sets pages per query (default 3).
 */
import type { ScrapedJob } from "./types.js";
import { keepTruckingJobs } from "./relevance.js";

interface JoobleJob {
  id?: number | string;
  title?: string;
  location?: string;
  snippet?: string;
  salary?: string;
  source?: string;
  type?: string;
  link?: string;
  company?: string;
  updated?: string;
}

const QUERIES = [
  "CDL A truck driver",
  "OTR truck driver",
  "regional truck driver",
  "local CDL driver",
  "flatbed truck driver",
  "reefer truck driver",
  "tanker truck driver",
  "owner operator",
  "CDL B driver",
  "team truck driver",
];

const STATE_RE = /,\s*([A-Z]{2})\b/;

function strip(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function detect(text: string) {
  const t = text.toLowerCase();
  const equipment = t.includes("flatbed") ? "Flatbed"
    : t.includes("step deck") ? "Step Deck"
    : t.includes("reefer") || t.includes("refrigerated") ? "Reefer"
    : t.includes("tanker") ? "Tanker" : "Dry Van";
  const route_type = t.includes("local") || t.includes("home daily") ? "Local"
    : t.includes("dedicated") ? "Dedicated"
    : t.includes("regional") ? "Regional" : "OTR";
  const home_time = t.includes("home daily") ? "Home Daily" : t.includes("home weekly") ? "Home Weekly" : undefined;
  return { equipment, route_type, home_time };
}

export async function fetchJoobleJobs(apiKey: string): Promise<ScrapedJob[]> {
  const maxPages = Math.max(1, Math.min(10, Number(process.env.JOOBLE_PAGES ?? 3) || 1));
  const seen = new Set<string>();
  const results: ScrapedJob[] = [];

  for (const keywords of QUERIES) {
    for (let page = 1; page <= maxPages; page++) {
      try {
        const res = await fetch(`https://jooble.org/api/${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ keywords, location: "United States", page: String(page) }),
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) {
          console.warn(`[Jooble] "${keywords}" p${page} returned ${res.status}`);
          break;
        }
        const data = (await res.json()) as { totalCount?: number; jobs?: JoobleJob[] };
        const jobs = data.jobs ?? [];
        console.log(`[Jooble] "${keywords}" p${page} → ${jobs.length} (total ${data.totalCount ?? "?"})`);

        for (const j of jobs) {
          if (!j.title || !j.link) continue;
          const key = String(j.id ?? j.link);
          if (seen.has(key)) continue;
          seen.add(key);

          const description = strip(j.snippet ?? "");
          const location = (j.location ?? "").trim() || "United States";
          const state = location.match(STATE_RE)?.[1];
          const city = state ? location.split(",")[0].trim() : undefined;
          results.push({
            title: strip(j.title),
            company: (j.company ?? "").trim() || "Unknown",
            location,
            city,
            state,
            ...detect(`${j.title} ${description}`),
            description: description || undefined,
            pay_rate: j.salary?.trim() || undefined,
            source_url: j.link,
            source_carrier: (j.company ?? "").trim() || "Jooble",
            external_apply_url: j.link,
          });
        }
        if (jobs.length < 20) break;
        await new Promise((r) => setTimeout(r, 500));
      } catch (e) {
        console.warn(`[Jooble] Error on "${keywords}" p${page}:`, e);
        break;
      }
    }
  }

  console.log(`[Jooble] Fetched ${results.length} unique jobs`);
  return keepTruckingJobs(results, "Jooble");
}
