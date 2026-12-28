import { useActiveSite, SITE_LABELS, SITE_DOMAINS, type ActiveSite } from "@/hooks/useActiveSite";

// Switches the admin between sites. Business Contacts, Outreach, and the
// Analytics tabs all read the active site from this same context and scope
// their data to it — truck-driver-jobs' own tables/events default to "tdj",
// and the eld/Sentry marketing site (no admin of its own) posts its
// enquiries and pageviews here tagged "eld".
const WORKSPACES: { id: ActiveSite; label: string; dot: string }[] = [
  { id: "tdj", label: SITE_LABELS.tdj, dot: "bg-brand-orange" },
  { id: "eld", label: SITE_LABELS.eld, dot: "bg-blue-500" },
];

export default function WorkspaceSwitcher() {
  const { site, setSite } = useActiveSite();
  const current = WORKSPACES.find((w) => w.id === site) ?? WORKSPACES[0];

  return (
    <div className="border-b border-brand-border bg-brand-orange-light/40 p-3">
      <label className="mb-1.5 block px-1 text-[10px] font-bold uppercase tracking-wider text-brand-orange">
        Active Workspace
      </label>
      <div className="relative">
        <select
          aria-label="Active workspace"
          value={site}
          onChange={(e) => setSite(e.target.value as ActiveSite)}
          className="w-full appearance-none rounded-lg border-2 border-brand-orange bg-brand-surface py-2.5 pl-8 pr-8 text-base font-bold text-brand-text outline-none"
        >
          {WORKSPACES.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </select>
        <span className={`pointer-events-none absolute left-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full ${current.dot}`} />
        <i className="ri-arrow-down-s-line pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-brand-text-muted" />
      </div>
      <p className="mt-1.5 truncate px-1 text-[10px] text-brand-text-muted">{SITE_DOMAINS[site]}</p>
    </div>
  );
}
