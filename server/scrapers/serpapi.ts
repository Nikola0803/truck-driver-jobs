/**
 * SerpApi — Google Jobs search
 * https://serpapi.com/google-jobs-api
 * API: GET https://serpapi.com/search.json?engine=google_jobs&q=...&api_key=...
 */
import type { ScrapedJob } from "./types.js";
import { isRelevantTruckingJobTitle } from "./types.js";

const BASE = "https://serpapi.com/search.json";

interface GoogleJobResult {
  title?: string;
  company_name?: string;
  location?: string;
  description?: string;
  job_highlights?: { title?: string; items?: string[] }[];
  apply_options?: { link?: string; title?: string }[];
  detected_extensions?: {
    salary?: string;
    schedule_type?: string;
    work_from_home?: boolean;
    posted_at?: string;
  };
}

interface SerpApiResponse {
  jobs_results?: GoogleJobResult[];
  error?: string;
  search_metadata?: { status?: string };
}

const QUERIES = [
  "CDL-A truck driver jobs",
  "CDL class A OTR driver",
  "flatbed truck driver CDL hiring",
  "reefer truck driver CDL",
  "tanker driver CDL jobs",
  "dedicated truck driver CDL",
  "owner operator trucking jobs",
  "CDL local delivery driver",
  // Dispatch
  "freight dispatcher trucking jobs",
  "load planner trucking company",
  "logistics coordinator trucking",
  // ELD & Telematics
  "ELD technician trucking fleet",
  "telematics specialist trucking",
  // Safety & Compliance
  "DOT compliance officer trucking",
  "fleet safety manager jobs",
  "CDL driver trainer jobs",
  "transportation safety coordinator",
  // Maintenance
  "diesel mechanic truck fleet jobs",
  "fleet technician heavy truck",
  "preventive maintenance technician trucking",
  // Operations
  "terminal manager trucking jobs",
  "fleet manager trucking company",
  "transportation operations coordinator",
];

function detectEquipment(text: string): string {
  const t = text.toLowerCase();
  if (t.includes("flatbed") || t.includes("flat bed")) return "Flatbed";
  if (t.includes("step deck") || t.includes("stepdeck")) return "Step Deck";
  if (t.includes("reefer") || t.includes("refrigerated")) return "Reefer";
  if (t.includes("tanker")) return "Tanker";
  return "Dry Van";
}

function detectRouteType(text: string): string {
  const t = text.toLowerCase();
  if (t.includes("local") || t.includes("home daily")) return "Local";
  if (t.includes("dedicated")) return "Dedicated";
  if (t.includes("regional")) return "Regional";
  return "OTR";
}

function detectHomeTime(text: string): string | undefined {
  const t = text.toLowerCase();
  if (t.includes("home daily") || t.includes("home every night")) return "Home Daily";
  if (t.includes("home weekly") || t.includes("home every week")) return "Home Weekly";
  if (t.includes("home every 2 weeks") || t.includes("bi-weekly home")) return "Home Every 2 Weeks";
  if (t.includes("regional") && !t.includes("otr")) return "Home Weekly";
  return undefined;
}

export async function fetchSerpApiJobs(apiKey: string): Promise<ScrapedJob[]> {
  const seen = new Set<string>();
  const results: ScrapedJob[] = [];

  for (const query of QUERIES) {
    try {
      const url = new URL(BASE);
      url.searchParams.set("engine", "google_jobs");
      url.searchParams.set("q", query);
      url.searchParams.set("location", "United States");
      url.searchParams.set("hl", "en");
      url.searchParams.set("gl", "us");
      url.searchParams.set("chips", "date_posted:week");
      url.searchParams.set("api_key", apiKey);

      const res = await fetch(url.toString(), {
        headers: {
          Accept: "application/json",
          "User-Agent": "TruckDriverJobs.co/1.0",
        },
        signal: AbortSignal.timeout(25_000),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        console.warn(`[SerpApi] Query "${query}" returned ${res.status}: ${body.slice(0, 300)}`);
        continue;
      }

      const data = (await res.json()) as SerpApiResponse;
      if (data.error) {
        console.warn(`[SerpApi] API error on "${query}":`, data.error);
        continue;
      }

      const jobs = data.jobs_results ?? [];
      console.log(`[SerpApi] "${query}" → ${jobs.length} results`);

      for (const job of jobs) {
        const title = job.title ?? "";
        const company = job.company_name ?? "Unknown";
        const dedupKey = `${title}||${company}`.toLowerCase();

        if (!title || seen.has(dedupKey)) continue;
        if (!isRelevantTruckingJobTitle(title)) continue;
        seen.add(dedupKey);

        // Flatten highlights into description supplement
        const highlightText = (job.job_highlights ?? [])
          .flatMap((h) => h.items ?? [])
          .join(" ");
        const text = `${title} ${job.description ?? ""} ${highlightText}`;

        // Best apply link from options
        const applyUrl =
          job.apply_options?.find((o) => o.title?.toLowerCase().includes("apply"))?.link ??
          job.apply_options?.[0]?.link ??
          "";

        const salary = job.detected_extensions?.salary ?? undefined;

        results.push({
          title,
          company,
          location: job.location ?? "United States",
          route_type: detectRouteType(text),
          equipment: detectEquipment(text),
          home_time: detectHomeTime(text),
          description: job.description?.slice(0, 3000) ?? undefined,
          pay_rate: salary,
          source_url: applyUrl || undefined,
          source_carrier: company,
          external_apply_url: applyUrl || undefined,
        });
      }
    } catch (e) {
      console.warn(`[SerpApi] Error on "${query}":`, e);
    }
  }

  console.log(`[SerpApi] Fetched ${results.length} unique jobs`);
  return results;
}
