/**
 * Keeps the job board on topic.
 *
 * Several sources (Jobicy, JobDataLake, SerpApi, Adzuna) return jobs that only
 * mention "driver", "transportation" or "truck" somewhere in the text, so
 * software engineers at autonomous-truck companies, lawyers at logistics
 * startups and sales reps end up listed as CDL jobs. This check looks at the
 * job TITLE, which is what the driver sees and what Google indexes.
 *
 * Trucking-industry office and shop jobs (dispatch, maintenance, ELD, safety,
 * operations) are kept too, matching the categories in detectCategory.
 */

/** Title must contain at least one of these. */
const KEEP_TITLE = [
  /\bcdl\b/,
  /\bclass[\s-]*(a|b)\b/,
  /\btruck\s*(driver|driving)\b/,
  /\btrucker\b/,
  /\bowner[\s-]*operators?\b/,
  /\b(otr|over[\s-]the[\s-]road)\b/,
  /\b(flatbed|reefer|tanker|hazmat|dry van|step[\s-]?deck|lowboy|car hauler|dump truck|tow truck|box truck|straight truck)\b/,
  /\b(team|solo|regional|local|dedicated|linehaul|line haul|ltl|yard|route|delivery|shuttle|hostler|jockey|spotter|transport|tractor[\s-]trailer|semi)\s+drivers?\b/,
  /\bdrivers?\b/, // generic "Driver" titles are fine once the exclusions below have run
  /\bdiesel\s+(mechanic|technician|tech)\b/,
  /\b(fleet|truck|trailer)\s+(mechanic|technician)\b/,
  /\b(truck|freight|fleet|load|trucking)\s+dispatch(er)?\b/,
  /\bdispatcher\b/,
  /\b(yard jockey|yard hostler|hostler|spotter)\b/,
  /\b(motor vehicle|truck|tractor) operator\b/, // USAJOBS titles (federal driving jobs)
];

/**
 * Trucking-industry office and shop roles the site now lists next to driving jobs
 * (the Dispatch, Maintenance, ELD & Telematics, Safety & Compliance and Operations
 * categories in detectCategory). These are kept even when the title also says
 * "manager", "director" or "recruiter", which are dropped for other jobs.
 */
const TRUCKING_CONTEXT = /\b(truck|trucking|fleet|freight|transportation|transport|logistics|terminal|carrier|motor carrier|dot|fmcsa|cdl|driver|drivers|dispatch|ltl|otr)\b/;
const INDUSTRY_TITLE = [
  /\bdispatch(er|ers|ing)?\b/,
  /\b(load|freight) planner\b/,
  /\bfreight (broker|agent)\b/,
  /\bcarrier (relations|sales|rep|representative)\b/,
  /\blogistics (coordinator|specialist|manager|supervisor)\b/,
  /\b(diesel|fleet|truck|trailer|heavy truck|heavy duty|tractor) (mechanic|technician|tech)s?\b/,
  /\blube (tech|technician)\b/,
  /\bpreventive maintenance\b/,
  /\bpm (tech|technician)\b/,
  /\b(shop|maintenance) (foreman|supervisor|manager)\b/,
  /\beld\b/,
  /\b(telematics|omnitracs)\b/,
  /\bdot compliance\b/,
  /\bdriver (trainer|recruiter|manager|leader|coordinator|instructor)\b/,
  /\b(cdl|trucking) (instructor|trainer|recruiter)\b/,
  /\b(terminal|fleet|transportation) (manager|supervisor|coordinator|director|specialist|lead)\b/,
];
/** These roles count only next to a trucking word (a "Safety Manager" from a fleet search, not a bank's compliance officer). */
const INDUSTRY_TITLE_WITH_CONTEXT = [
  /\bsafety (manager|director|coordinator|specialist|supervisor)\b/,
  /\bcompliance (officer|specialist|coordinator|manager)\b/,
  /\brisk manager\b/,
  /\boperations (manager|coordinator|supervisor)\b/,
  /\bwarehouse manager\b/,
];

/** Never trucking jobs, whatever else the title says. */
const HARD_DROP_TITLE = [
  /\bdriverless\b/,
  /\bautonomous\b/,
  /\bself[\s-]driving\b/,
  /\bdevice drivers?\b/,
  /\b(software|firmware|hardware|perception|robotics|machine learning|ml|ai|data|cloud|devops|site reliability|security|network|systems?|electrical|mechanical|controls?|validation|test|qa|quality|product|solutions?|sales)\s+(engineer|engineering|developer|architect|scientist|analyst|manager|lead)\b/,
  /\b(engineer|engineering|developer|programmer|scientist|architect)\b/,
  /\b(counsel|attorney|lawyer|paralegal|legal)\b/,
  /\b(designer|ux|ui|copywriter|content writer)\b/,
  /\b(nurse|rn|lpn|physician|therapist|pharmac|medical assistant|caregiver)\b/,
  /\b(intern|internship)\b/,
  /\b(uber|lyft|doordash|instacart|grubhub|rideshare|ride[\s-]share)\b/,
];

/** Dropped for driving titles, but allowed for the trucking-industry roles above. */
const SOFT_DROP_TITLE = [
  /\b(account executive|business development|sales development|sales representative|account manager|customer success)\b/,
  /\b(marketing|recruiter|recruiting|talent acquisition|human resources|hr\b|payroll|accountant|accounting|finance|financial|controller|auditor)\b/,
  /\b(product manager|program manager|project manager)\b/,
  /\b(director|vice president|vp|chief|head of|principal)\b/,
];

/** True for trucking-industry office and shop roles (dispatch, maintenance, ELD, safety, operations). */
export function isTruckingIndustryTitle(t: string): boolean {
  if (INDUSTRY_TITLE.some((re) => re.test(t))) return true;
  return TRUCKING_CONTEXT.test(t) && INDUSTRY_TITLE_WITH_CONTEXT.some((re) => re.test(t));
}

export function isTruckingTitle(title: string | null | undefined): boolean {
  const t = ` ${(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  if (t.trim().length < 3) return false;
  if (HARD_DROP_TITLE.some((re) => re.test(t))) return false;
  if (isTruckingIndustryTitle(t)) return true;
  if (SOFT_DROP_TITLE.some((re) => re.test(t))) return false;
  return KEEP_TITLE.some((re) => re.test(t));
}

/** Filter a scraper's results and log how many were dropped. */
export function keepTruckingJobs<T extends { title: string }>(jobs: T[], source: string): T[] {
  const kept = jobs.filter((j) => isTruckingTitle(j.title));
  const dropped = jobs.length - kept.length;
  if (dropped > 0) {
    console.log(`[Relevance/${source}] dropped ${dropped} off-topic job(s), kept ${kept.length}`);
  }
  return kept;
}
