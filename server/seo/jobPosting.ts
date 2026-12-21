/**
 * schema.org JobPosting for job pages, built to pass Google's job posting rules.
 *
 * Fixes over the old inline version:
 * - baseSalary used a text value ("$1,700–$2,000/week"); Google needs numbers.
 * - directApply was always true; it is only true for jobs posted on this site.
 *   Aggregated jobs send drivers to the original posting.
 * - employmentType was always FULL_TIME; owner-operator and 1099 jobs are CONTRACTOR.
 * - addressRegion fell back to "US" when no state was known.
 */

export interface JobRow {
  id: number;
  title: string;
  company: string;
  location: string | null;
  city: string | null;
  state: string | null;
  route_type: string | null;
  equipment: string | null;
  home_time: string | null;
  description: string | null;
  pay_rate: string | null;
  pay_period: string | null;
  created_at: string | null;
  is_aggregated?: number | null;
  external_apply_url?: string | null;
}

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho",
  IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina",
  ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia",
  WI: "Wisconsin", WY: "Wyoming", DC: "District of Columbia",
};
const NAME_TO_CODE: Record<string, string> = Object.fromEntries(
  Object.entries(STATE_NAMES).map(([code, name]) => [name.toLowerCase(), code])
);

/** Two-letter state code from a state column or a "City, ST" location. */
export function stateCode(job: Pick<JobRow, "state" | "location">): string | undefined {
  const raw = (job.state ?? "").trim();
  if (raw.length === 2 && STATE_NAMES[raw.toUpperCase()]) return raw.toUpperCase();
  if (raw && NAME_TO_CODE[raw.toLowerCase()]) return NAME_TO_CODE[raw.toLowerCase()];
  const parts = (job.location ?? "").split(",").map((p) => p.trim());
  for (const p of parts.slice(1)) {
    const token = p.split(/\s+/)[0];
    if (token.length === 2 && STATE_NAMES[token.toUpperCase()]) return token.toUpperCase();
    if (NAME_TO_CODE[p.toLowerCase()]) return NAME_TO_CODE[p.toLowerCase()];
  }
  return undefined;
}

export function stateName(code: string | undefined): string | undefined {
  return code ? STATE_NAMES[code] : undefined;
}

/** "/cdl-jobs/<slug>" slug for a state code, e.g. NC -> north-carolina */
export function stateSlug(code: string | undefined): string | undefined {
  const name = stateName(code);
  return name ? name.toLowerCase().replace(/\s+/g, "-") : undefined;
}

/** Parse "$1,700–$2,000/week", "$0.65 CPM", "$85k - $95k a year" into numbers and a unit. */
export function parsePay(payRate: string | null, payPeriod: string | null):
  { min: number; max?: number; unit: "HOUR" | "WEEK" | "MONTH" | "YEAR" } | null {
  if (!payRate) return null;
  const text = `${payRate} ${payPeriod ?? ""}`.toLowerCase();
  // Per-mile pay has no schema.org unit Google accepts, so leave it out of baseSalary
  if (/\b(cpm|per mile|\/\s*mile|cents)\b/.test(text) || /\bmile\b/.test(text)) return null;

  const nums: number[] = [];
  const re = /\$?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(payRate)) !== null && nums.length < 2) {
    let n = parseFloat(m[1].replace(/,/g, ""));
    if (m[2]) n *= 1000;
    if (n > 0) nums.push(n);
  }
  if (!nums.length) return null;

  let unit: "HOUR" | "WEEK" | "MONTH" | "YEAR";
  if (/hour|hr\b|\/h\b/.test(text)) unit = "HOUR";
  else if (/week|wk\b|weekly/.test(text)) unit = "WEEK";
  else if (/month|mo\b/.test(text)) unit = "MONTH";
  else if (/year|annual|yr\b|salary/.test(text)) unit = "YEAR";
  else unit = nums[0] >= 20000 ? "YEAR" : nums[0] >= 500 ? "WEEK" : "HOUR";

  const [a, b] = nums;
  return b && b > a ? { min: a, max: b, unit } : { min: a, unit };
}

export function employmentType(job: Pick<JobRow, "title" | "description">): string[] {
  const t = `${job.title} ${job.description ?? ""}`.toLowerCase();
  const types: string[] = [];
  if (/owner[\s-]*operator|1099|independent contractor|lease purchase/.test(t)) types.push("CONTRACTOR");
  if (/part[\s-]*time/.test(t)) types.push("PART_TIME");
  if (/\b(seasonal|temporary|temp)\b/.test(t)) types.push("TEMPORARY");
  if (!types.length || /full[\s-]*time|w-?2\b|company driver/.test(t)) types.unshift("FULL_TIME");
  return [...new Set(types)];
}

export function buildJobPostingJsonLd(job: JobRow, opts: {
  canonical: string;
  description: string;
  datePosted: string;
  validThrough: string;
}): Record<string, unknown> {
  const code = stateCode(job);
  const city = (job.city ?? "").trim() || ((job.location ?? "").split(",")[0] ?? "").trim();

  const address: Record<string, string> = { "@type": "PostalAddress", addressCountry: "US" };
  if (city && city.toLowerCase() !== "united states" && city.toLowerCase() !== "usa") address.addressLocality = city;
  if (code) address.addressRegion = code;

  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: job.title,
    description: opts.description,
    identifier: { "@type": "PropertyValue", name: "TruckDriverJobs.co", value: String(job.id) },
    datePosted: opts.datePosted,
    validThrough: opts.validThrough,
    employmentType: employmentType(job),
    hiringOrganization: { "@type": "Organization", name: job.company },
    jobLocation: { "@type": "Place", address },
    url: opts.canonical,
    // Only jobs posted on this site can be applied for here end to end
    directApply: !job.is_aggregated && !job.external_apply_url,
    industry: "Transportation and Logistics",
    occupationalCategory: "53-3032.00 Heavy and Tractor-Trailer Truck Drivers",
  };

  const pay = parsePay(job.pay_rate, job.pay_period);
  if (pay) {
    ld.baseSalary = {
      "@type": "MonetaryAmount",
      currency: "USD",
      value: pay.max
        ? { "@type": "QuantitativeValue", minValue: pay.min, maxValue: pay.max, unitText: pay.unit }
        : { "@type": "QuantitativeValue", value: pay.min, unitText: pay.unit },
    };
  }
  return ld;
}

/** JSON for a <script type="application/ld+json"> block, safe against "</script>" in job text. */
export function jsonLdScript(ld: Record<string, unknown>): string {
  const json = JSON.stringify(ld)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `<script type="application/ld+json">${json}</script>`;
}
