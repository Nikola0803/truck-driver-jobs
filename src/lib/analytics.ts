/**
 * Lightweight site-wide analytics tracker.
 * Posts events to /api/track (public endpoint, no auth required) so
 * anonymous visitors are captured, not just logged-in users.
 */

const SESSION_KEY = "tdj_analytics_session";
const REFERRER_KEY = "tdj_analytics_referrer_sent";
const OPT_OUT_KEY = "tdj_analytics_optout";

// Set by useAuth's AuthProvider whenever the signed-in user is an admin, so
// an admin's own browsing never counts — this covers any device the whole
// time they're signed in, with no IP involved. It does NOT cover being
// signed out on that same device; for that, this same browser can also be
// opted out permanently (see isOptedOut below), independent of login state.
let adminExcluded = false;
export function setAdminExcluded(value: boolean) {
  adminExcluded = value;
}

/**
 * A permanent, per-browser opt-out — needed because this is signed out too,
 * and because fleetsentry.co (eld) has no login at all to key off of. Visit
 * any page once with ?tdj_optout=1 (or the eld-side ?eld_optout=1) and that
 * browser stops sending analytics events entirely, until ?..._optout=0 is
 * visited. Deliberately not IP-based — we never store visitor IPs.
 */
function isOptedOut(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("tdj_optout");
    if (flag === "1") localStorage.setItem(OPT_OUT_KEY, "1");
    else if (flag === "0") localStorage.removeItem(OPT_OUT_KEY);
    return localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

/** For an explicit UI toggle (e.g. an admin settings page), rather than the ?tdj_optout= URL param. */
export function isAnalyticsOptedOut(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setAnalyticsOptOut(value: boolean) {
  try {
    if (value) localStorage.setItem(OPT_OUT_KEY, "1");
    else localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // ignore — e.g. localStorage disabled/full
  }
}

export function getSessionId(): string {
  let id = sessionStorage.getItem(SESSION_KEY);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

function getUtmParams(): { utm_source: string | null; utm_medium: string | null; utm_campaign: string | null } {
  const params = new URLSearchParams(window.location.search);
  return {
    utm_source: params.get("utm_source"),
    utm_medium: params.get("utm_medium"),
    utm_campaign: params.get("utm_campaign"),
  };
}

/** Get the referrer to attribute this visit to — only the *first* referrer
 * of the browser session is meaningful (in-app navigation isn't a "referrer"). */
function getAttributedReferrer(): string | null {
  const alreadySent = sessionStorage.getItem(REFERRER_KEY);
  if (alreadySent) return null;
  sessionStorage.setItem(REFERRER_KEY, "1");
  return document.referrer || null;
}

export function track(eventType: string, metadata: Record<string, unknown> = {}) {
  if (adminExcluded || isOptedOut()) return;

  const payload = {
    event_type: eventType,
    session_id: getSessionId(),
    path: window.location.pathname,
    referrer: getAttributedReferrer(),
    ...getUtmParams(),
    metadata,
  };

  try {
    fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => { /* analytics failures should never break the app */ });
  } catch {
    // ignore — analytics should never throw
  }
}

export function trackPageview() {
  track("pageview");
}
