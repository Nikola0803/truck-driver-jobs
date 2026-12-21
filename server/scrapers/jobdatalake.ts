/**
 * JobDataLake Job API
 * https://www.jobdatalake.com
 * API: GET https://api.jobdatalake.com/v1/jobs
 * Header: X-API-Key: <key>
 * Params: query, per_page, page, country
 */
import type { ScrapedJob } from "./types.js";
import { isRelevantTruckingJobTitle } from "./types.js";

const BASE = "https://api.jobdatalake.com/v1/jobs";

interface JDLJob {
  id?: string;
  title?: string;
  company?: string;
  company_name?: string;
  location?: string;
  city?: string;
  state?: string;
  country?: string;
  description?: string;
  salary?: string;
  salary_min?: number;
  salary_max?: number;
  salary_period?: string;
  url?: string;
  apply_url?: string;
  job_url?: string;
  source_url?: string;
  posted_at?: string;
  employment_type?: string;
}

const QUERIES = [
  "CDL-A truck driver",
  "CDL-B driver",
  "flatbed truck driver CDL",
  "reefer truck driver CDL",
  "tanker truck driver CDL",
  "dedicated truck driver CDL",
  "owner operator CDL",
  "OTR truck driver CDL",
  "CDL-C driver",
  "Class C CDL driver",
  "local CDL-A driver",
  "CDL-A regional driver",
  // Dispatch
  "freight dispatcher trucking",
  "load planner trucking company",
  "logistics coordinator trucking",
  // ELD & Telematics
  "ELD technician trucking fleet",
  "telematics specialist trucking",
  "Omnitracs technician fleet",
  // Safety & Compliance
  "DOT compliance officer trucking",
  "fleet safety manager",
  "CDL driver trainer",
  "transportation safety coordinator",
  // Maintenance
  "diesel mechanic truck fleet",
  "fleet technician heavy truck",
  "preventive maintenance technician trucking",
  // Operations
  "terminal manager trucking",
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
  return undefined;
}

function formatPay(salary?: string, min?: number, max?: number, period?: string): string | undefined {
  if (salary && salary.trim()) return salary.trim();
  if (!min || min < 1) return undefined;
  const p = (period ?? "").toLowerCase();
  if (p === "week" || p === "weekly") {
    return max && max > min
      ? `$${Math.round(min).toLocaleString()}–$${Math.round(max).toLocaleString()}/week`
      : `$${Math.round(min).toLocaleString()}/week`;
  }
  if (p === "year" || p === "yearly" || p === "annual" || min > 5000) {
    const wMin = Math.round(min / 52);
    const wMax = max && max > min ? Math.round(max / 52) : null;
    return wMax
      ? `$${wMin.toLocaleString()}–$${wMax.toLocaleString()}/week`
      : `$${wMin.toLocaleString()}/week`;
  }
  if (min < 2) {
    return max && max > min
      ? `$${min.toFixed(2)}–$${max.toFixed(2)}/mile`
      : `$${min.toFixed(2)}/mile`;
  }
  return `$${Math.round(min).toLocaleString()}/week`;
}

export async function fetchJobDataLakeJobs(apiKey: string): Promise<ScrapedJob[]> {
  const seen = new Set<string>();
  const results: ScrapedJob[] = [];

  for (const query of QUERIES) {
    try {
      const url = new URL(BASE);
      url.searchParams.set("query", query);
      url.searchParams.set("per_page", "50");
      url.searchParams.set("country", "us");

      const res = await fetch(url.toString(), {
        headers: {
          "X-API-Key": apiKey,
          Accept: "application/json",
          "User-Agent": "TruckDriverJobs.co/1.0",
        },
        signal: AbortSignal.timeout(20_000),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        console.warn(`[JobDataLake] Query "${query}" returned ${res.status}: ${body.slice(0, 300)}`);
        continue;
      }

      const raw = (await res.json()) as any;
      // Handle both { data: [...] } and direct array responses
      const jobs: JDLJob[] = Array.isArray(raw) ? raw : (raw.data ?? raw.jobs ?? raw.results ?? []);
      console.log(`[JobDataLake] "${query}" → ${jobs.length} results`);

      for (const job of jobs) {
        const title = job.title ?? "";
        const company = job.company ?? job.company_name ?? "Unknown";
        const applyUrl = job.apply_url ?? job.url ?? job.job_url ?? job.source_url ?? "";
        const dedupKey = `${title}||${company}`.toLowerCase();

        if (!title || seen.has(dedupKey)) continue;
        if (!isRelevantTruckingJobTitle(title)) continue;
        seen.add(dedupKey);

        const city = job.city ?? "";
        const state = job.state ?? "";
        const location = [city, state, job.location].filter(Boolean).join(", ") || job.country || "United States";
        const text = `${title} ${job.description ?? ""}`;

        results.push({
          title,
          company,
          location,
          city: city || undefined,
          state: state || undefined,
          route_type: detectRouteType(text),
          equipment: detectEquipment(text),
          home_time: detectHomeTime(text),
          description: job.description?.slice(0, 3000) ?? undefined,
          pay_rate: formatPay(undefined, job.salary_min, job.salary_max, job.salary_period),
          source_url: applyUrl || undefined,
          source_carrier: company,
          external_apply_url: applyUrl || undefined,
        });
      }
    } catch (e) {
      console.warn(`[JobDataLake] Error on "${query}":`, e);
    }
  }

  console.log(`[JobDataLake] Fetched ${results.length} unique jobs`);
  return results;
}
