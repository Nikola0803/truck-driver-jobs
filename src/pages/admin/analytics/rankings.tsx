import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AnalyticsTabs from "./AnalyticsTabs";
import { useActiveSite, SITE_DOMAINS, type ActiveSite } from "@/hooks/useActiveSite";

interface GscRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export default function AnalyticsRankings() {
  const { site } = useActiveSite();
  const [searchParams] = useSearchParams();
  const days = parseInt(searchParams.get("days") ?? "28", 10);
  const [rows, setRows] = useState<GscRow[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string>;

  useEffect(() => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ days: String(days) });
    if (site) params.set("site", site);
    fetch(`/api/admin/analytics/gsc?${params}`, { headers: authHeaders })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => {
        if (!d) return;
        setConfigured(d.configured ?? false);
        setRows(d.rows ?? []);
        if (d.error) setError(d.error);
      })
      .catch(() => setError("Request failed"))
      .finally(() => setLoading(false));
  }, [days, site]);

  return (
    <div className="p-6 md:p-8">
      <div className="mb-2">
        <h1 className="font-heading text-2xl font-bold text-brand-text">Analytics</h1>
        <p className="mt-1 text-sm text-brand-text-secondary">Platform performance · {SITE_DOMAINS[site]}</p>
      </div>

      <AnalyticsTabs />

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
        </div>
      ) : configured === false ? (
        <SetupGuide site={site} />
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6">
          <p className="text-sm font-semibold text-red-700">GSC API Error</p>
          <p className="mt-1 text-xs text-red-600">{error}</p>
          <SetupGuide site={site} compact />
        </div>
      ) : (
        <KeywordTable rows={rows} days={days} />
      )}
    </div>
  );
}

function KeywordTable({ rows, days }: { rows: GscRow[]; days: number }) {
  const [sort, setSort] = useState<"clicks" | "impressions" | "position">("clicks");

  const sorted = [...rows].sort((a, b) => {
    if (sort === "position") return a.position - b.position;
    return b[sort] - a[sort];
  });

  const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
  const totalImpressions = rows.reduce((s, r) => s + r.impressions, 0);

  return (
    <div className="space-y-5">
      {/* Summary */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          { label: "Total Clicks", value: totalClicks.toLocaleString(), icon: "ri-cursor-line", color: "text-brand-orange" },
          { label: "Impressions", value: totalImpressions.toLocaleString(), icon: "ri-eye-line", color: "text-blue-500" },
          { label: "Avg CTR", value: rows.length ? `${(rows.reduce((s, r) => s + r.ctr, 0) / rows.length * 100).toFixed(1)}%` : "—", icon: "ri-percent-line", color: "text-green-500" },
          { label: "Avg Position", value: rows.length ? (rows.reduce((s, r) => s + r.position, 0) / rows.length).toFixed(1) : "—", icon: "ri-trophy-line", color: "text-purple-500" },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-brand-border bg-brand-surface p-4">
            <i className={`${s.icon} text-xl ${s.color}`} />
            <p className="mt-2 text-xl font-bold text-brand-text">{s.value}</p>
            <p className="text-xs text-brand-text-muted">{s.label} · {days}d</p>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="rounded-xl border border-brand-border bg-brand-surface">
        <div className="flex items-center justify-between border-b border-brand-border px-5 py-3">
          <h3 className="font-heading text-sm font-bold text-brand-text">Top Search Queries</h3>
          <div className="flex gap-1">
            {(["clicks", "impressions", "position"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSort(s)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  sort === s ? "bg-brand-orange text-white" : "border border-brand-border text-brand-text-muted hover:border-brand-orange hover:text-brand-orange"
                }`}
              >
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {sorted.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-sm text-brand-text-muted">
            No data yet — GSC takes a few days after verification to populate.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-brand-border bg-brand-bg">
                  <th className="px-4 py-2.5 text-left font-semibold text-brand-text-muted uppercase tracking-wider">#</th>
                  <th className="px-4 py-2.5 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Query</th>
                  <th className="px-4 py-2.5 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Clicks</th>
                  <th className="px-4 py-2.5 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Impressions</th>
                  <th className="px-4 py-2.5 text-right font-semibold text-brand-text-muted uppercase tracking-wider">CTR</th>
                  <th className="px-4 py-2.5 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Position</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {sorted.map((r, i) => (
                  <tr key={i} className="hover:bg-brand-bg transition-colors">
                    <td className="px-4 py-2.5 text-brand-text-muted">{i + 1}</td>
                    <td className="px-4 py-2.5 font-medium text-brand-text max-w-xs truncate">{r.keys[0]}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-brand-orange">{r.clicks.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-brand-text-muted">{r.impressions.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-brand-text-muted">{(r.ctr * 100).toFixed(1)}%</td>
                    <td className="px-4 py-2.5 text-right">
                      <span className={`font-semibold ${r.position <= 3 ? "text-green-600" : r.position <= 10 ? "text-blue-600" : "text-brand-text-muted"}`}>
                        {r.position.toFixed(1)}
                      </span>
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

function SetupGuide({ site, compact = false }: { site: ActiveSite; compact?: boolean }) {
  const envVar = site === "tdj" ? "GSC_SITE_URL" : `GSC_SITE_URL_${site.toUpperCase()}`;
  const domain = SITE_DOMAINS[site];
  return (
    <div className={`rounded-xl border border-dashed border-brand-border bg-brand-surface ${compact ? "mt-4 p-4" : "p-8"}`}>
      {!compact && (
        <div className="mb-6 text-center">
          <i className="ri-search-eye-line text-4xl text-brand-orange" />
          <h3 className="mt-3 text-base font-bold text-brand-text">Connect Google Search Console · {domain}</h3>
          <p className="mt-1 text-sm text-brand-text-muted max-w-sm mx-auto">
            See the exact queries driving organic traffic — keywords, positions, clicks, CTR.
          </p>
        </div>
      )}
      <ol className="space-y-4 text-sm text-brand-text-secondary">
        {[
          { n: 1, text: <>Go to <a href="https://console.cloud.google.com" target="_blank" rel="noopener noreferrer" className="text-brand-orange underline">console.cloud.google.com</a> → Create a project → Enable <strong>Search Console API</strong></> },
          { n: 2, text: <>Create a <strong>Service Account</strong> → Download the JSON key file → Copy the entire JSON content (the same key works for both sites — only the site URL below changes)</> },
          { n: 3, text: <>In <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer" className="text-brand-orange underline">Google Search Console</a>, open the <strong>{domain}</strong> property → Settings → Users and permissions → Add the service account email with <strong>Full</strong> access</> },
          { n: 4, text: <>On the VPS, add to <code className="rounded bg-brand-border px-1 font-mono text-[11px]">/var/www/truck-driver-jobs/server/.env</code>:</> },
        ].map((step) => (
          <li key={step.n} className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-orange text-[11px] font-bold text-white">{step.n}</span>
            <span>{step.text}</span>
          </li>
        ))}
      </ol>
      <pre className="mt-4 rounded-lg bg-brand-bg border border-brand-border p-3 text-[11px] font-mono text-brand-text overflow-x-auto">{`GSC_KEY_JSON='{"type":"service_account","project_id":"...","private_key":"...","client_email":"...@....iam.gserviceaccount.com",...}'
${envVar}=https://${domain}/`}</pre>
      <p className="mt-3 text-xs text-brand-text-muted">Then restart the server: <code className="rounded bg-brand-border px-1 font-mono">pm2 restart truck-driver-jobs --update-env</code></p>
    </div>
  );
}
