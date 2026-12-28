import { createContext, useContext, useState, type ReactNode } from "react";

// Which site's data the admin is currently viewing. "tdj" is
// truckdriverjobs.co (this codebase); "eld" is the separate Sentry/ELD
// marketing site (Nikola0803/eld) — it has no admin of its own, so its
// enquiries, outreach and analytics (posted here across origins) are all
// viewed through this same admin, scoped by this switch.
export type ActiveSite = "tdj" | "eld";

export const SITE_LABELS: Record<ActiveSite, string> = {
  tdj: "TruckDriverJobs",
  eld: "Sentry / ELD",
};

export const SITE_DOMAINS: Record<ActiveSite, string> = {
  tdj: "truckdriverjobs.co",
  eld: "fleetsentry.co",
};

// Admin routes that only make sense for truckdriverjobs.co (its own job
// board/directory/recruitment funnel) — nothing on fleetsentry.co to manage
// there. Kept here, next to the sidebar's own filtering, so a direct link
// to one of these while Sentry/ELD is active redirects somewhere sensible
// instead of showing tdj's data under the wrong workspace.
// "/admin" (the dashboard index) matches only itself, exactly — it is not a
// prefix of the other routes below, unlike every other entry here, which
// also covers its own sub-routes (e.g. "/admin/campaigns/:id").
export const TDJ_ONLY_ADMIN_PATHS = [
  "/admin", "/admin/leads", "/admin/campaigns", "/admin/groups", "/admin/queue",
  "/admin/drivers", "/admin/jobs", "/admin/scraper", "/admin/directory",
];

const STORAGE_KEY = "tdj_admin_active_site";

interface ActiveSiteContextType {
  site: ActiveSite;
  setSite: (site: ActiveSite) => void;
}

const ActiveSiteContext = createContext<ActiveSiteContextType | undefined>(undefined);

function readStored(): ActiveSite {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === "eld" ? "eld" : "tdj";
}

export function ActiveSiteProvider({ children }: { children: ReactNode }) {
  const [site, setSiteState] = useState<ActiveSite>(readStored);

  const setSite = (next: ActiveSite) => {
    setSiteState(next);
    localStorage.setItem(STORAGE_KEY, next);
  };

  return (
    <ActiveSiteContext.Provider value={{ site, setSite }}>
      {children}
    </ActiveSiteContext.Provider>
  );
}

export function useActiveSite(): ActiveSiteContextType {
  const ctx = useContext(ActiveSiteContext);
  if (!ctx) throw new Error("useActiveSite must be used within an ActiveSiteProvider");
  return ctx;
}
