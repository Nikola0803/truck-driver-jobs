/**
 * Keeps the job board on topic.
 *
 * Several sources (Jobicy, JobDataLake, SerpApi, Adzuna) return jobs that only
 * mention "driver", "transportation" or "truck" somewhere in the text, so
 * software engineers at autonomous-truck companies, lawyers at logistics
 * startups and sales reps end up listed as CDL jobs. This check looks at the
 * job TITLE, which is what the driver sees and what Google indexes.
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

/** Any of these in the title means it is not a driving job, whatever else it says. */
const DROP_TITLE = [
  /\bdriverless\b/,
  /\bautonomous\b/,
  /\bself[\s-]driving\b/,
  /\bdevice drivers?\b/,
  /\b(software|firmware|hardware|perception|robotics|machine learning|ml|ai|data|cloud|devops|site reliability|security|network|systems?|electrical|mechanical|controls?|validation|test|qa|quality|product|solutions?|sales)\s+(engineer|engineering|developer|architect|scientist|analyst|manager|lead)\b/,
  /\b(engineer|engineering|developer|programmer|scientist|architect)\b/,
  /\b(counsel|attorney|lawyer|paralegal|legal)\b/,
  /\b(account executive|business development|sales development|sales representative|account manager|customer success)\b/,
  /\b(marketing|recruiter|recruiting|talent acquisition|human resources|hr\b|payroll|accountant|accounting|finance|financial|controller|auditor)\b/,
  /\b(designer|ux|ui|copywriter|content writer|product manager|program manager|project manager)\b/,
  /\b(nurse|rn|lpn|physician|therapist|pharmac|medical assistant|caregiver)\b/,
  /\b(director|vice president|vp|chief|head of|principal|intern|internship)\b/,
  /\b(uber|lyft|doordash|instacart|grubhub|rideshare|ride[\s-]share)\b/,
];

export function isTruckingTitle(title: string | null | undefined): boolean {
  const t = ` ${(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  if (t.trim().length < 3) return false;
  if (DROP_TITLE.some((re) => re.test(t))) return false;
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
