/**
 * Generic XML job feed importer for CPC publisher programs.
 *
 * Talroo, Talent.com, Appcast, Jobg8, Joveo and most other job ad networks
 * hand publishers one big XML file of sponsored jobs. They all use the same
 * shape (Indeed's old format): <source><job><title/><company/><city/>...</job>.
 * Field names vary a little, so each field below accepts several aliases.
 *
 * Configure with the JOB_FEEDS env var, one feed per line:
 *   JOB_FEEDS="Talroo|https://feed.example.com/talroo.xml.gz
 *   Talent|https://feed.example.com/talent.xml"
 * (A JSON array of {"name","url"} objects also works.)
 *
 * Feeds can be hundreds of MB, so the body is streamed and parsed one <job>
 * at a time. FEED_MAX_JOBS caps how many jobs are kept per feed (default 5000).
 */
import type { ScrapedJob } from "./types.js";
import { isTruckingTitle } from "./relevance.js";

export interface FeedConfig { name: string; url: string }

export function parseFeedConfig(raw: string | undefined): FeedConfig[] {
  if (!raw || !raw.trim()) return [];
  const text = raw.trim();
  if (text.startsWith("[")) {
    try {
      const arr = JSON.parse(text) as FeedConfig[];
      return arr.filter((f) => f && f.name && /^https?:\/\//.test(f.url));
    } catch {
      console.warn("[Feeds] JOB_FEEDS is not valid JSON");
      return [];
    }
  }
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf("|");
      return i > 0 ? { name: line.slice(0, i).trim(), url: line.slice(i + 1).trim() } : { name: "Feed", url: line };
    })
    .filter((f) => /^https?:\/\//.test(f.url));
}

const US_STATES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO",
  connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID",
  illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA",
  maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN",
  mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
  "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR",
  pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD",
  tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA",
  "west virginia": "WV", wisconsin: "WI", wyoming: "WY", "district of columbia": "DC",
};
const STATE_CODES = new Set(Object.values(US_STATES));

function normState(raw: string): string | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  if (s.length === 2 && STATE_CODES.has(s.toUpperCase())) return s.toUpperCase();
  return US_STATES[s.toLowerCase()];
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

/** Read the text of the first matching tag (CDATA or plain). */
function field(block: string, names: string[]): string {
  for (const name of names) {
    const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i");
    const m = block.match(re);
    if (m) {
      let v = m[1].trim();
      const cdata = v.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
      v = cdata ? cdata[1] : decodeEntities(v);
      if (v.trim()) return v.trim();
    }
  }
  return "";
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function detectEquipment(t: string): string {
  if (t.includes("flatbed") || t.includes("flat bed")) return "Flatbed";
  if (t.includes("step deck") || t.includes("stepdeck")) return "Step Deck";
  if (t.includes("reefer") || t.includes("refrigerated")) return "Reefer";
  if (t.includes("tanker")) return "Tanker";
  return "Dry Van";
}

function detectRouteType(t: string): string {
  if (t.includes("local") || t.includes("home daily")) return "Local";
  if (t.includes("dedicated")) return "Dedicated";
  if (t.includes("regional")) return "Regional";
  return "OTR";
}

function detectHomeTime(t: string): string | undefined {
  if (t.includes("home daily") || t.includes("home every night")) return "Home Daily";
  if (t.includes("home weekly") || t.includes("home every week")) return "Home Weekly";
  return undefined;
}

/** Turn one <job> block into a ScrapedJob, or null if it is unusable or outside the US. */
export function parseFeedJob(block: string, feedName: string): ScrapedJob | null {
  const title = stripTags(field(block, ["title", "jobtitle", "job_title", "name"]));
  const url = field(block, ["url", "link", "apply_url", "applyurl", "joburl", "job_url"]);
  if (!title || !/^https?:\/\//.test(url)) return null;

  const country = field(block, ["country", "countrycode", "country_code"]).toUpperCase();
  if (country && !["US", "USA", "UNITED STATES", "UNITED STATES OF AMERICA"].includes(country)) return null;

  const company = stripTags(field(block, ["company", "companyname", "company_name", "employer", "advertiser"])) || "Unknown";
  const city = stripTags(field(block, ["city", "locality"]));
  const state = normState(stripTags(field(block, ["state", "region", "statecode", "state_code"])));
  let location = stripTags(field(block, ["location", "formattedlocation", "formatted_location"]));
  if (!location) location = [city, state].filter(Boolean).join(", ") || "United States";

  const description = stripTags(field(block, ["description", "body", "jobdescription", "job_description", "snippet"])).slice(0, 3000);
  const salary = stripTags(field(block, ["salary", "pay", "compensation", "salary_text"]));
  const text = `${title} ${description}`.toLowerCase();

  return {
    title,
    company,
    location,
    city: city || undefined,
    state,
    route_type: detectRouteType(text),
    equipment: detectEquipment(text),
    home_time: detectHomeTime(text),
    description: description || undefined,
    pay_rate: salary || undefined,
    source_url: url,
    source_carrier: feedName,
    external_apply_url: url,
  };
}

/** Stream a feed and return its US trucking jobs. */
export async function fetchXmlFeedJobs(feed: FeedConfig): Promise<ScrapedJob[]> {
  const maxJobs = Math.max(100, Number(process.env.FEED_MAX_JOBS ?? 5000) || 5000);
  const maxBytes = 1024 * 1024 * Math.max(10, Number(process.env.FEED_MAX_MB ?? 500) || 500);

  const res = await fetch(feed.url, {
    headers: { "User-Agent": "TruckDriverJobs.co feed importer", Accept: "application/xml,text/xml,*/*" },
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

  let stream: ReadableStream<Uint8Array> = res.body;
  const isGzipFile = /\.gz($|\?)/i.test(feed.url) && !/gzip/i.test(res.headers.get("content-encoding") ?? "");
  if (isGzipFile) stream = stream.pipeThrough(new DecompressionStream("gzip") as any);

  const reader = stream.pipeThrough(new TextDecoderStream() as any).getReader() as ReadableStreamDefaultReader<string>;
  const jobs: ScrapedJob[] = [];
  let buffer = "";
  let bytes = 0;
  let seen = 0;

  outer: while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    bytes += value.length;

    let start: number;
    while ((start = buffer.search(/<job[\s>]/i)) !== -1) {
      const end = buffer.toLowerCase().indexOf("</job>", start);
      if (end === -1) break;
      const block = buffer.slice(start, end + 6);
      buffer = buffer.slice(end + 6);
      seen++;
      const job = parseFeedJob(block, feed.name);
      if (job && isTruckingTitle(job.title)) {
        jobs.push(job);
        if (jobs.length >= maxJobs) break outer;
      }
    }
    // Keep memory flat if the feed has huge text outside <job> blocks
    if (buffer.length > 5_000_000) buffer = buffer.slice(-1_000_000);
    if (bytes > maxBytes) {
      console.warn(`[Feeds/${feed.name}] stopped after ${Math.round(bytes / 1e6)} MB`);
      break;
    }
  }
  reader.cancel().catch(() => {});
  console.log(`[Feeds/${feed.name}] read ${seen} jobs, kept ${jobs.length} US trucking jobs`);
  return jobs;
}
