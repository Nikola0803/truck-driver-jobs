import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AnalyticsTabs from "./AnalyticsTabs";

interface GoalRow {
  name: string;
  visitors: number;
  visits: number;
}

interface GoalsData {
  totals: { visitors: number; visits: number };
  rows: GoalRow[];
}

const EVENT_LABELS: Record<string, string> = {
  pageview: "Page View",
  job_view: "Viewed a Job",
  lead_submit: "Submitted Lead",
  quick_apply: "Quick Applied",
  signup: "Signed Up",
};

export default function AnalyticsGoals() {
  const [searchParams] = useSearchParams();
  const days = parseInt(searchParams.get("days") ?? "30", 10);
  // Set by the workspace switcher once more than one site reports into this
  // admin; omitted (or "all") combines every site's events.
  const site = searchParams.get("site");
  const [data, setData] = useState<GoalsData | null>(null);
  const [loading, setLoading] = useState(true);

  const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ days: String(days) });
    if (site) params.set("site", site);
    fetch(`/api/admin/analytics/goals?${params}`, { headers: authHeaders })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setData(d); })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [days, site]);

  const rows = data?.rows ?? [];
  const totalVisitors = data?.totals.visitors ?? 0;
  const max = rows[0]?.visitors ?? 1;

  return (
    <div className="p-6 md:p-8">
      <div className="mb-2">
        <h1 className="font-heading text-2xl font-bold text-brand-text">Analytics</h1>
        <p className="mt-1 text-sm text-brand-text-secondary">
          Platform performance · truckdriverjobs.co · every event we log counts as a goal
        </p>
      </div>

      <AnalyticsTabs />

      <div className="rounded-xl border border-brand-border bg-brand-surface">
        <div className="border-b border-brand-border px-5 py-3">
          <h3 className="font-heading text-sm font-bold text-brand-text">Goals</h3>
        </div>

        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-sm text-brand-text-muted">
            No goals in this range yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-brand-border">
                  <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Goal</th>
                  <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Event</th>
                  <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Visitors</th>
                  <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Visits</th>
                  <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Conversion</th>
                  <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider w-32">Bar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {rows.map((g) => (
                  <tr key={g.name} className="hover:bg-brand-bg transition-colors">
                    <td className="px-4 py-2.5 font-medium text-brand-text">
                      {EVENT_LABELS[g.name] ?? g.name}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-brand-text-muted">{g.name}</td>
                    <td className="px-4 py-2.5 text-right text-brand-text">{g.visitors.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-brand-text-muted">{g.visits.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-brand-text-muted">
                      {totalVisitors > 0 ? `${Math.round((g.visitors / totalVisitors) * 100)}%` : "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="h-1.5 w-full rounded-full bg-brand-bg overflow-hidden">
                        <div
                          className="h-full rounded-full bg-brand-orange"
                          style={{ width: `${Math.round((g.visitors / max) * 100)}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
