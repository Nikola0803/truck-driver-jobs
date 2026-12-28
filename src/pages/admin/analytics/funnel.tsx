import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AnalyticsTabs from "./AnalyticsTabs";
import { useActiveSite } from "@/hooks/useActiveSite";

interface FunnelStep {
  label: string;
  value: number;
}

interface ChannelRow {
  channel: string;
  visited: number;
  jobViewed: number;
  leads: number;
}

interface FunnelData {
  steps: FunnelStep[];
  byChannel: ChannelRow[];
}

export default function AnalyticsFunnel() {
  const { site } = useActiveSite();
  const [searchParams] = useSearchParams();
  const days = parseInt(searchParams.get("days") ?? "30", 10);
  const [data, setData] = useState<FunnelData | null>(null);
  const [loading, setLoading] = useState(true);

  const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string>;

  useEffect(() => {
    setLoading(true);
    fetch(`/api/admin/analytics/funnel?days=${days}&site=${site}`, { headers: authHeaders })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => { if (d) setData(d); })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [days, site]);

  const steps = data?.steps ?? [];
  const topValue = steps[0]?.value ?? 1;
  const channels = data?.byChannel ?? [];

  const STEP_COLORS = ["#f97316", "#fb923c", "#fdba74", "#fed7aa"];

  return (
    <div className="p-6 md:p-8">
      <div className="mb-2">
        <h1 className="font-heading text-2xl font-bold text-brand-text">Analytics</h1>
        <p className="mt-1 text-sm text-brand-text-secondary">Platform performance · truckdriverjobs.co</p>
      </div>

      <AnalyticsTabs />

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
        </div>
      ) : (
        <>
          {/* Funnel visualization */}
          <div className="mb-6 rounded-xl border border-brand-border bg-brand-surface p-6">
            <h3 className="mb-5 font-heading text-sm font-bold text-brand-text">Conversion Funnel</h3>
            <div className="space-y-3">
              {steps.map((step, i) => {
                const pct = topValue > 0 ? Math.round((step.value / topValue) * 100) : 0;
                const dropFromPrev = i > 0 && steps[i - 1].value > 0
                  ? Math.round(((steps[i - 1].value - step.value) / steps[i - 1].value) * 100)
                  : null;
                return (
                  <div key={step.label}>
                    <div className="mb-1 flex items-baseline justify-between text-xs">
                      <span className="font-medium text-brand-text">{step.label}</span>
                      <div className="flex items-center gap-3">
                        {dropFromPrev !== null && (
                          <span className="text-red-500 font-medium">−{dropFromPrev}% drop</span>
                        )}
                        <span className="font-semibold text-brand-text">{step.value.toLocaleString()}</span>
                        <span className="text-brand-text-muted w-10 text-right">{pct}%</span>
                      </div>
                    </div>
                    <div className="h-8 w-full rounded-md bg-brand-bg overflow-hidden">
                      <div
                        className="h-full rounded-md transition-all duration-500 flex items-center px-3"
                        style={{
                          width: `${Math.max(pct, 2)}%`,
                          backgroundColor: STEP_COLORS[i] ?? "#f97316",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* By channel table */}
          <div className="rounded-xl border border-brand-border bg-brand-surface">
            <div className="border-b border-brand-border px-5 py-3">
              <h3 className="font-heading text-sm font-bold text-brand-text">Funnel by Channel</h3>
            </div>
            {channels.length === 0 ? (
              <div className="flex h-32 items-center justify-center text-sm text-brand-text-muted">No channel data.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-brand-border">
                      <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Channel</th>
                      <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Visited</th>
                      <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Viewed Job</th>
                      <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Leads</th>
                      <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Conv. %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border">
                    {channels.map((ch) => (
                      <tr key={ch.channel} className="hover:bg-brand-bg transition-colors">
                        <td className="px-4 py-2.5 font-medium text-brand-text">{ch.channel}</td>
                        <td className="px-4 py-2.5 text-right text-brand-text">{ch.visited.toLocaleString()}</td>
                        <td className="px-4 py-2.5 text-right text-brand-text-muted">{ch.jobViewed.toLocaleString()}</td>
                        <td className="px-4 py-2.5 text-right text-brand-text-muted">{ch.leads}</td>
                        <td className="px-4 py-2.5 text-right">
                          <span className={`font-semibold ${ch.leads > 0 ? "text-green-600" : "text-brand-text-muted"}`}>
                            {ch.visited > 0 ? `${((ch.leads / ch.visited) * 100).toFixed(1)}%` : "—"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
