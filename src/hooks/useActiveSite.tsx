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
