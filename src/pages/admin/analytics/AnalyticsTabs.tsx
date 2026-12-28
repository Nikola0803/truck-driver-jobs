import { NavLink, useSearchParams } from "react-router-dom";

const TABS = [
  { href: "/admin/analytics", label: "Overview", icon: "ri-dashboard-line", end: true },
  { href: "/admin/analytics/live", label: "Live", icon: "ri-live-line", end: false },
  { href: "/admin/analytics/sources", label: "Sources", icon: "ri-share-forward-line", end: false },
  { href: "/admin/analytics/funnel", label: "Funnel", icon: "ri-filter-3-line", end: false },
  { href: "/admin/analytics/sessions", label: "Journeys", icon: "ri-route-line", end: false },
  { href: "/admin/analytics/rankings", label: "Rankings", icon: "ri-search-eye-line", end: false },
  { href: "/admin/analytics/goals", label: "Goals", icon: "ri-flag-2-line", end: false },
  { href: "/admin/analytics/map", label: "Map", icon: "ri-earth-line", end: false },
];

const DAYS_OPTIONS = [7, 14, 30, 60, 90];

interface AnalyticsTabsProps {
  showDays?: boolean;
}

export default function AnalyticsTabs({ showDays = true }: AnalyticsTabsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const days = parseInt(searchParams.get("days") ?? "30", 10);

  const setDays = (d: number) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("days", String(d));
      return next;
    });
  };

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-1 rounded-lg border border-brand-border bg-brand-surface p-1">
        {TABS.map((t) => (
          <NavLink
            key={t.href}
            to={{ pathname: t.href, search: searchParams.toString() }}
            end={t.end}
            className={({ isActive }) =>
              `inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                isActive
                  ? "bg-brand-orange text-white"
                  : "text-brand-text-muted hover:bg-brand-bg hover:text-brand-text"
              }`
            }
          >
            <i className={t.icon} />
            {t.label}
          </NavLink>
        ))}
      </div>

      {showDays && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-brand-text-muted">Range:</span>
          {DAYS_OPTIONS.map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                days === d
                  ? "bg-brand-orange text-white"
                  : "border border-brand-border text-brand-text hover:border-brand-orange hover:text-brand-orange"
              }`}
            >
              {d}d
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
