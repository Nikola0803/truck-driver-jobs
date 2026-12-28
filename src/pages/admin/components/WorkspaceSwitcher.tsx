// Scaffold for switching this admin between sites (truck-driver-jobs, and
// eld/sentry once that repo is connected and wired in). Only one real
// workspace exists today, so this just shows it plus a disabled placeholder
// — swap the placeholder for a real option (and real routing) once a second
// site's data is reachable from here.
const WORKSPACES = [
  { id: "tdj", label: "TruckDriverJobs", disabled: false },
  { id: "eld", label: "Sentry / ELD — coming soon", disabled: true },
];

export default function WorkspaceSwitcher() {
  return (
    <div className="border-b border-brand-border p-3">
      <label className="mb-1.5 block px-1 text-[10px] font-bold uppercase tracking-wider text-foreground-400">
        Workspace
      </label>
      <select
        aria-label="Active workspace"
        value="tdj"
        disabled
        className="w-full cursor-not-allowed rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm font-bold text-foreground-950 outline-none disabled:opacity-80"
      >
        {WORKSPACES.map((w) => (
          <option key={w.id} value={w.id} disabled={w.disabled}>
            {w.label}
          </option>
        ))}
      </select>
    </div>
  );
}
