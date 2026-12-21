export interface ScrapedJob {
  title: string;
  company: string;
  location: string;
  city?: string;
  state?: string;
  route_type?: string;
  equipment?: string;
  experience_required?: string;
  pay_rate?: string;
  pay_period?: string;
  home_time?: string;
  description?: string;
  benefits?: string[];
  requirements?: string[];
  source_url: string;
  source_carrier: string;
  external_apply_url?: string;
}

export interface CarrierConfig {
  name: string;
  /** Main jobs listing URL to scrape */
  url: string;
  /** Scraper strategy */
  strategy: "schema-org" | "cheerio" | "xml-feed";
  /** Optional additional URLs (pagination, specific category pages) */
  extraUrls?: string[];
  /** Overrides for equipment type if not in scraped data */
  defaultEquipment?: string;
  defaultRouteType?: string;
}

export interface ScrapeResult {
  carrier: string;
  url: string;
  jobs: ScrapedJob[];
  error?: string;
  scrapedAt: string;
}

// Third-party job search APIs (SerpApi/Google Jobs, JobDataLake, JSearch) run
// broad keyword queries ("logistics coordinator", "load planner", "fleet
// manager") that pull in unrelated roles with no trucking connection at all —
// e.g. "Technical Buyer", "Junior Buyer/Planner", "National Medical
// Director". The query string alone isn't a reliable filter; every result's
// title must also pass this check before it's accepted.
const TITLE_ALLOWLIST = [
  "cdl", "truck driver", "truck", "trucking", "driver", "fleet", "dispatch",
  "freight", "logistics", "diesel mechanic", "terminal manager", "eld",
  "telematics", "omnitracs", "owner operator", "transportation", "dot compliance",
];
const TITLE_BLOCKLIST = [
  "buyer", "planner/buyer", "medical director", "nurse", "physician",
  "veterinary", "vet ", "dentist", "teacher", "software engineer",
  "accountant", "attorney", "lawyer", "paralegal", "realtor", "real estate",
  "insurance agent", "loan officer", "data scientist", "data analyst",
];

export function isRelevantTruckingJobTitle(title: string): boolean {
  const t = title.toLowerCase();
  if (TITLE_BLOCKLIST.some((term) => t.includes(term))) return false;
  return TITLE_ALLOWLIST.some((term) => t.includes(term));
}
