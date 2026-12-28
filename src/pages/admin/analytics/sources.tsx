import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AnalyticsTabs from "./AnalyticsTabs";
import { useActiveSite } from "@/hooks/useActiveSite";

interface SourceRow {
  key: string;
  visitors: number;
  visits: number;
  job_views: number;
  job_viewers: number;
}

interface SourceData {
  dim: string;
  rows: SourceRow[];
}

type Dim = "channel" | "referrer_domain" | "utm_source" | "utm_medium" | "utm_campaign";

const DIMS: { key: Dim; label: string }[] = [
  { key: "channel", label: "Channel" },
  { key: "referrer_domain", label: "Referrer Domain" },
  { key: "utm_source", label: "UTM Source" },
  { key: "utm_medium", label: "UTM Medium" },
  { key: "utm_campaign", label: "UTM Campaign" },
];

const CHANNEL_COLORS: Record<string, string> = {
  "Organic Search": "text-green-600 bg-green-50",
  "Direct": "text-blue-600 bg-blue-50",
  "Social": "text-pink-600 bg-pink-50",
  "Email": "text-purple-600 bg-purple-50",
  "Paid Search": "text-yellow-700 bg-yellow-50",
  "Referral": "text-orange-600 bg-orange-50",
};

function classifyChannel(domain: string): string {
  if (!domain) return "Direct";
  const d = domain.toLowerCase();
  if (/google|bing|yahoo|duckduckgo|baidu|yandex|ecosia/.test(d)) return "Organic Search";
  if (/googleads|doubleclick|adwords/.test(d)) return "Paid Search";
  if (/facebook|instagram|twitter|x\.com|linkedin|tiktok|pinterest|reddit|youtube|snap/.test(d)) return "Social";
  if (/mail|email|newsletter|substack|mailchimp|sendgrid/.test(d)) return "Email";
  return "Referral";
}

export default function AnalyticsSources() {
  const { site } = useActiveSite();
  const [searchParams] = useSearchParams();
  const days = parseInt(searchParams.get("days") ?? "30", 10);
  const [dim, setDim] = useState<Dim>("channel");
  const [refData, setRefData] = useState<SourceData | null>(null);
  const [loading, setLoading] = useState(true);

  const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string>;

  useEffect(() => {
    setLoading(true);
    // Always fetch referrer_domain — we derive channel from it client-side
    const fetchDim = dim === "channel" ? "referrer_domain" : dim;
    fetch(`/api/admin/analytics/sources?days=${days}&dim=${fetchDim}&site=${site}`, { headers: authHeaders })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => { if (d) setRefData(d); })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [days, dim, site]);

  // Build channel-grouped rows from referrer_domain data
  const rows: SourceRow[] = (() => {
    const raw = refData?.rows ?? [];
    if (dim !== "channel") return raw;
    const map = new Map<string, SourceRow>();
    for (const r of raw) {
      const ch = classifyChannel(r.key);
      const existing = map.get(ch);
      if (existing) {
        existing.visitors += r.visitors;
        existing.visits += r.visits;
        existing.job_views += r.job_views;
        existing.job_viewers += r.job_viewers;
      } else {
        map.set(ch, { key: ch, ...r });
      }
    }
    return [...map.values()].sort((a, b) => b.visitors - a.visitors);
  })();

  const max = rows[0]?.visitors ?? 1;

  return (
    <div className="p-6 md:p-8">
      <div className="mb-2">
        <h1 className="font-heading text-2xl font-bold text-brand-text">Analytics</h1>
        <p className="mt-1 text-sm text-brand-text-secondary">Platform performance · truckdriverjobs.co</p>
      </div>

      <AnalyticsTabs />

      {/* Dimension tabs */}
      <div className="mb-5 flex flex-wrap gap-1 rounded-lg border border-brand-border bg-brand-surface p-1 w-fit">
        {DIMS.map((d) => (
          <button
            key={d.key}
            onClick={() => setDim(d.key)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              dim === d.key
                ? "bg-brand-orange text-white"
                : "text-brand-text-muted hover:bg-brand-bg hover:text-brand-text"
            }`}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-brand-border bg-brand-surface">
        <div className="border-b border-brand-border px-5 py-3">
          <h3 className="font-heading text-sm font-bold text-brand-text">
            Traffic Sources — {DIMS.find((d) => d.key === dim)?.label}
          </h3>
        </div>

        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-sm text-brand-text-muted">
            No data for this dimension yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-brand-border">
                  <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Source</th>
                  <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Visitors</th>
                  <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Visits</th>
                  <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Job Views</th>
                  <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Job View Rate</th>
                  <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider w-32">Bar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {rows.map((r) => (
                  <tr key={r.key} className="hover:bg-brand-bg transition-colors">
                    <td className="px-4 py-2.5 font-medium text-brand-text max-w-[200px] truncate">
                      {dim === "channel" ? (
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${CHANNEL_COLORS[r.key] ?? "text-brand-text bg-brand-bg"}`}>
                          {r.key || "Direct"}
                        </span>
                      ) : (r.key || "(none)")}
                    </td>
                    <td className="px-4 py-2.5 text-right text-brand-text">{r.visitors.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-brand-text-muted">{r.visits.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-brand-text-muted">{r.job_views.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-brand-text-muted">
                      {r.visitors > 0 ? `${Math.round((r.job_viewers / r.visitors) * 100)}%` : "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="h-1.5 w-full rounded-full bg-brand-bg overflow-hidden">
                        <div
                          className="h-full rounded-full bg-brand-orange"
                          style={{ width: `${Math.round((r.visitors / max) * 100)}%` }}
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
