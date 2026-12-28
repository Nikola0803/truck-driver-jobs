import { useActiveSite, SITE_LABELS, type ActiveSite } from "@/hooks/useActiveSite";

// Switches the admin between sites. Business Contacts, Outreach, and the
// Analytics tabs all read the active site from this same context and scope
// their data to it — truck-driver-jobs' own tables/events default to "tdj",
// and the eld/Sentry marketing site (no admin of its own) posts its
// enquiries and pageviews here tagged "eld".
const WORKSPACES: { id: ActiveSite; label: string }[] = [
  { id: "tdj", label: SITE_LABELS.tdj },
  { id: "eld", label: SITE_LABELS.eld },
];

export default function WorkspaceSwitcher() {
  const { site, setSite } = useActiveSite();

  return (
    <div className="border-b border-brand-border p-3">
      <label className="mb-1.5 block px-1 text-[10px] font-bold uppercase tracking-wider text-foreground-400">
        Workspace
      </label>
      <select
        aria-label="Active workspace"
        value={site}
        onChange={(e) => setSite(e.target.value as ActiveSite)}
        className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm font-bold text-foreground-950 outline-none"
      >
        {WORKSPACES.map((w) => (
          <option key={w.id} value={w.id}>
            {w.label}
          </option>
        ))}
      </select>
    </div>
  );
}
