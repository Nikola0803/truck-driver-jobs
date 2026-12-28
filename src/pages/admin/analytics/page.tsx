import { useEffect, useState, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AnalyticsTabs from "./AnalyticsTabs";
import {
  AreaChart, Area, BarChart, Bar, Line, ComposedChart, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend,
} from "recharts";
import { db } from "@/lib/db";
import { useActiveSite, SITE_DOMAINS } from "@/hooks/useActiveSite";
import { isAnalyticsOptedOut, setAnalyticsOptOut } from "@/lib/analytics";

interface SiteAnalytics {
  days: number;
  pageviews: number;
  visitors: number;
  directVisits: number;
  totalLeads: number;
  byDay: { day: string; pageviews: number; visitors: number }[];
  leadsByDay: { day: string; leads: number }[];
  topPages: { path: string; views: number; visitors: number }[];
  topReferrers: { referrer_domain: string; visits: number }[];
  utmSources: { utm_source: string; visits: number }[];
  utmCampaigns: { utm_campaign: string; visits: number }[];
  jobViewsByPath: { path: string; views: number }[];
  categoryStats: { category: string; count: number }[];
  cdlClassStats: { cdl_class: string; count: number }[];
  leadCdlStats: { cdl_class: string; count: number }[];
  prevPageviews: number;
  prevVisitors: number;
  prevTotalLeads: number;
  prevByDay: { offset: number; pageviews: number; visitors: number }[];
  prevLeadsByDay: { offset: number; leads: number }[];
}

interface PlatformStats {
  totalJobs: number;
  activeJobs: number;
  totalLeads: number;
  leadsLast30: number;
  leadsLast7: number;
}

type ChartMetric = "visitors" | "pageviews" | "leads";
type SourceTab = "referrer" | "utm";
type PageTab = "all" | "jobs";

function Delta({ now, prev }: { now: number; prev: number }) {
  if (!prev) return null;
  const pct = ((now - prev) / prev) * 100;
  const up = pct >= 0;
  return (
    <span className={`text-xs font-semibold ${up ? "text-green-600" : "text-red-500"}`}>
      {up ? "▲" : "▼"} {Math.abs(pct).toFixed(0)}%
    </span>
  );
}

function StatCard({ label, value, sub, icon, delta }: { label: string; value: string; sub?: string; icon: string; delta?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-brand-border bg-brand-surface p-5">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-brand-text-muted">{label}</span>
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-orange-light">
          <i className={`${icon} text-sm text-brand-orange`} />
        </div>
      </div>
      <div className="flex items-baseline gap-2">
        <p className="font-heading text-3xl font-bold text-brand-text">{value}</p>
        {delta}
      </div>
      {sub && <p className="mt-1 text-xs text-brand-text-muted">{sub}</p>}
    </div>
  );
}

function Panel({ title, tabs, activeTab, onTab, rows, total, extraLabel, empty }: {
  title: string;
  tabs?: { label: string; key: string }[];
  activeTab?: string;
  onTab?: (k: string) => void;
  rows: { key: string; label?: string; value: number; extra?: string }[];
  total: number;
  extraLabel?: string;
  empty?: string;
}) {
  const max = rows[0]?.value ?? 1;
  return (
    <div className="rounded-xl border border-brand-border bg-brand-surface p-5">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-heading text-sm font-bold text-brand-text">{title}</h3>
        {tabs && (
          <div className="flex gap-1">
            {tabs.map((t) => (
              <button key={t.key} onClick={() => onTab?.(t.key)}
                className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                  activeTab === t.key
                    ? "bg-brand-orange text-white"
                    : "text-brand-text-muted hover:text-brand-text"
                }`}>
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-brand-text-muted">{empty ?? "No data yet."}</p>
      ) : (
        <div className="space-y-1.5">
          <div className="mb-1 flex justify-between text-[10px] font-semibold uppercase tracking-wider text-brand-text-muted">
            <span>Source</span>
            <span>{extraLabel ?? "Visits"}</span>
          </div>
          {rows.map((r) => (
            <div key={r.key} className="group relative">
              <div className="absolute inset-y-0 left-0 rounded-md bg-brand-orange-light transition-all"
                style={{ width: `${Math.round((r.value / max) * 100)}%` }} />
              <div className="relative flex items-center justify-between rounded-md px-2 py-1.5">
                <span className="text-xs text-brand-text truncate max-w-[65%]">{r.label ?? r.key}</span>
                <div className="flex items-center gap-2">
                  {r.extra && <span className="text-[10px] text-brand-text-muted">{r.extra}</span>}
                  <span className="text-xs font-semibold text-brand-text">{r.value.toLocaleString()}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Admins are already excluded from analytics on every device for as long as
 * they're signed in (see useAuth.tsx / setAdminExcluded). This toggle covers
 * the gap that login can't: the *same browser* when signed out. It has to be
 * set per browser/device, and per site — fleetsentry.co has its own identical
 * toggle since it has no login to key off of at all.
 */
function ExcludeThisBrowser() {
  const [optedOut, setOptedOut] = useState(() => isAnalyticsOptedOut());

  return (
    <button
      type="button"
      onClick={() => { const next = !optedOut; setAnalyticsOptOut(next); setOptedOut(next); }}
      title="Stop counting visits from this browser even when you're signed out. Only applies to this one browser/device — set it on each device you use."
      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
        optedOut
          ? "border-green-500 text-green-600"
          : "border-brand-border text-brand-text-muted hover:border-brand-orange hover:text-brand-orange"
      }`}
    >
      <i className={optedOut ? "ri-eye-off-line mr-1" : "ri-eye-line mr-1"} />
      {optedOut ? "This browser is excluded" : "Exclude this browser"}
    </button>
  );
}

export default function AnalyticsPage() {
  const { site: activeSite } = useActiveSite();
  const [searchParams, setSearchParams] = useSearchParams();
  const days = parseInt(searchParams.get("days") ?? "30", 10);
  const [site, setSite] = useState<SiteAnalytics | null>(null);
  const [siteLoading, setSiteLoading] = useState(true);
  const [platform, setPlatform] = useState<PlatformStats>({ totalJobs: 0, activeJobs: 0, totalLeads: 0, leadsLast30: 0, leadsLast7: 0 });
  const [chartMetric, setChartMetric] = useState<ChartMetric>("visitors");
  const [sourceTab, setSourceTab] = useState<SourceTab>("referrer");
  const [pageTab, setPageTab] = useState<PageTab>("all");
  // Keyed per site — this is just a saved shortcut link to each property's
  // own GSC dashboard, but one shared key meant switching workspaces still
  // showed whichever site's link was saved last (e.g. Sentry/ELD pointing
  // at truckdriverjobs.co's real GSC property).
  const gscUrlKey = `gsc_property_url_${activeSite}`;
  const [gscUrl, setGscUrl] = useState(() => { try { return localStorage.getItem(`gsc_property_url_${activeSite}`) || ""; } catch { return ""; } });
  const [gscInput, setGscInput] = useState("");
  const [showGscSetup, setShowGscSetup] = useState(false);

  useEffect(() => {
    try { setGscUrl(localStorage.getItem(gscUrlKey) || ""); } catch { setGscUrl(""); }
    setShowGscSetup(false);
    setGscInput("");
  }, [gscUrlKey]);

  const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string>;

  const loadSite = useCallback(async () => {
    setSiteLoading(true);
    try {
      const res = await fetch(`/api/admin/analytics/site?days=${days}&site=${activeSite}`, { headers: authHeaders });
      if (res.ok) setSite(await res.json());
    } catch (e) { console.error(e); }
    finally { setSiteLoading(false); }
  }, [days, activeSite]);

  useEffect(() => { loadSite(); }, [loadSite]);

  useEffect(() => {
    async function loadPlatform() {
      try {
        const now = new Date();
        const ago30 = new Date(now); ago30.setDate(now.getDate() - 30);
        const ago7 = new Date(now); ago7.setDate(now.getDate() - 7);
        const [jobsRes, activeRes, leadsRes] = await Promise.all([
          fetch("/api/jobs?count=exact&head=true"),
          fetch("/api/jobs?status=eq.active&count=exact&head=true"),
          fetch("/api/admin/leads", { headers: authHeaders }),
        ]);
        const jobsData = await jobsRes.json().catch(() => ({}));
        const activeData = await activeRes.json().catch(() => ({}));
        const leads = await leadsRes.json().catch(() => []);
        const arr = Array.isArray(leads) ? leads : [];
        setPlatform({
          totalJobs: jobsData.count ?? 0,
          activeJobs: activeData.count ?? 0,
          totalLeads: arr.length,
          leadsLast30: arr.filter((l: any) => new Date(l.created_at) >= ago30).length,
          leadsLast7: arr.filter((l: any) => new Date(l.created_at) >= ago7).length,
        });
      } catch (e) { console.error(e); }
    }
    loadPlatform();
  }, []);

  const [compare, setCompare] = useState(false);

  // Build one row per day-offset (0..days-1, today last) so the chart has no
  // gaps for quiet days, and so the previous-period line (which only has
  // offsets, not calendar dates) lines up positionally under each column.
  const chartData = (() => {
    if (!site) return [];
    const byDay = new Map(site.byDay.map((d) => [d.day, d]));
    const leadsByDay = new Map(site.leadsByDay.map((d) => [d.day, d.leads]));
    const prevByOffset = new Map(site.prevByDay.map((d) => [d.offset, d]));
    const prevLeadsByOffset = new Map(site.prevLeadsByDay.map((d) => [d.offset, d.leads]));
    const rows = [];
    for (let i = 0; i < site.days; i++) {
      const date = new Date();
      date.setDate(date.getDate() - (site.days - 1 - i));
      const key = date.toISOString().slice(0, 10);
      const today = byDay.get(key);
      const prev = prevByOffset.get(i);
      rows.push({
        day: key.slice(5), // MM-DD
        visitors: today?.visitors ?? 0,
        pageviews: today?.pageviews ?? 0,
        leads: leadsByDay.get(key) ?? 0,
        prevVisitors: prev?.visitors ?? 0,
        prevPageviews: prev?.pageviews ?? 0,
        prevLeads: prevLeadsByOffset.get(i) ?? 0,
      });
    }
    return rows;
  })();

  const sourceRows = sourceTab === "referrer"
    ? (site?.topReferrers ?? []).map((r) => ({ key: r.referrer_domain, value: r.visits }))
    : (site?.utmSources ?? []).map((u) => ({ key: u.utm_source, value: u.visits }));

  const pageRows = pageTab === "all"
    ? (site?.topPages ?? []).map((p) => ({ key: p.path, value: p.views, extra: `${p.visitors} vis.` }))
    : (site?.jobViewsByPath ?? []).map((p) => ({ key: p.path, value: p.views }));

  const saveGscUrl = () => {
    const url = gscInput.trim();
    if (!url) return;
    try { localStorage.setItem(gscUrlKey, url); } catch {}
    setGscUrl(url); setGscInput(""); setShowGscSetup(false);
  };

  const METRIC_OPTS: { key: ChartMetric; label: string; color: string }[] = [
    { key: "visitors", label: "Unique Visitors", color: "#f97316" },
    { key: "pageviews", label: "Page Views", color: "#3b82f6" },
    { key: "leads", label: "New Leads", color: "#22c55e" },
  ];
  const activeMetric = METRIC_OPTS.find((m) => m.key === chartMetric)!;

  return (
    <div className="p-6 md:p-8">
      {/* Header */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-brand-text">Analytics</h1>
          <p className="mt-1 text-sm text-brand-text-secondary">Platform performance · {SITE_DOMAINS[activeSite]}</p>
        </div>
        <div className="flex items-center gap-3">
          <ExcludeThisBrowser />
          <Link to="/admin/leads" className="rounded-lg border border-brand-border px-4 py-2 text-xs font-semibold text-brand-text hover:border-brand-orange hover:text-brand-orange">
            All Leads
          </Link>
        </div>
      </div>

      <AnalyticsTabs />

      {/* Stat cards */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Unique Visitors" value={(site?.visitors ?? 0).toLocaleString()} icon="ri-user-line"
          delta={site ? <Delta now={site.visitors} prev={site.prevVisitors} /> : null} />
        <StatCard label="Page Views" value={(site?.pageviews ?? 0).toLocaleString()} icon="ri-eye-line"
          delta={site ? <Delta now={site.pageviews} prev={site.prevPageviews} /> : null} />
        <StatCard label="New Leads" value={(site?.totalLeads ?? 0).toLocaleString()} icon="ri-user-add-line"
          delta={site ? <Delta now={site.totalLeads} prev={site.prevTotalLeads} /> : null} />
        <StatCard label="Direct Visits" value={(site?.directVisits ?? 0).toLocaleString()} sub="No referrer or campaign" icon="ri-link" />
      </div>

      {/* Main trend chart */}
      <div className="mb-6 rounded-xl border border-brand-border bg-brand-surface p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1">
            {METRIC_OPTS.map((m) => (
              <button key={m.key} onClick={() => setChartMetric(m.key)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  chartMetric === m.key ? "bg-brand-orange text-white" : "text-brand-text-muted hover:text-brand-text"
                }`}>
                {m.label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-brand-text-muted">
            <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
            Compare to previous period
          </label>
        </div>
        {siteLoading ? (
          <div className="flex h-[260px] items-center justify-center text-sm text-brand-text-muted">Loading…</div>
        ) : !site || site.pageviews === 0 ? (
          <div className="flex h-[260px] flex-col items-center justify-center text-center">
            <i className="ri-bar-chart-line text-3xl text-brand-text-muted" />
            <p className="mt-2 text-sm font-semibold text-brand-text">No traffic data yet</p>
            <p className="mt-1 max-w-xs text-xs text-brand-text-muted">
              Once {SITE_DOMAINS[activeSite]} gets visits, this chart fills in automatically.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <ComposedChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="mainMetricFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={activeMetric.color} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={activeMetric.color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb" }} />
              <Area type="monotone" dataKey={chartMetric} name={activeMetric.label}
                stroke={activeMetric.color} strokeWidth={2} fill="url(#mainMetricFill)" />
              {compare && (
                <Line type="monotone" dataKey={`prev${chartMetric[0].toUpperCase()}${chartMetric.slice(1)}`}
                  name="Previous period" stroke="#9ca3af" strokeWidth={2} strokeDasharray="4 3" dot={false} />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Sources + Pages breakdown */}
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Panel
          title="Traffic Sources"
          tabs={[{ label: "Referrers", key: "referrer" }, { label: "UTM Source", key: "utm" }]}
          activeTab={sourceTab}
          onTab={(k) => setSourceTab(k as SourceTab)}
          rows={sourceRows}
          total={site?.pageviews ?? 0}
          empty="No referral or campaign traffic yet."
        />
        <Panel
          title="Top Pages"
          tabs={activeSite === "tdj" ? [{ label: "All Pages", key: "all" }, { label: "Job Pages", key: "jobs" }] : undefined}
          activeTab={pageTab}
          onTab={(k) => setPageTab(k as PageTab)}
          rows={pageRows}
          total={site?.pageviews ?? 0}
          extraLabel="Views"
          empty="No page views yet."
        />
      </div>

      {activeSite === "tdj" && (
      <>
        <div className="rounded-xl border border-brand-border bg-brand-surface p-5">
          <h3 className="mb-3 font-heading text-sm font-bold text-brand-text">Active Jobs by Category</h3>
          {!site || site.categoryStats.length === 0 ? (
            <p className="py-6 text-center text-sm text-brand-text-muted">No category data yet — scrape jobs first.</p>
          ) : (
            <>
              {/* Driving */}
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-brand-orange">🚛 Driving</p>
              <ResponsiveContainer width="100%" height={40}>
                <BarChart
                  data={site.categoryStats.filter((s) => s.category === "CDL Driving")}
                  layout="vertical"
                  margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
                >
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="category" width={100} tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb" }} />
                  <Bar dataKey="count" name="Jobs" fill="#f97316" radius={[0, 4, 4, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
              {/* Office */}
              <p className="mb-1 mt-3 text-[10px] font-bold uppercase tracking-wider text-blue-500">💼 Office & Support</p>
              <ResponsiveContainer width="100%" height={Math.max(40, (site.categoryStats.filter((s) => s.category !== "CDL Driving").length) * 30)}>
                <BarChart
                  data={site.categoryStats.filter((s) => s.category !== "CDL Driving")}
                  layout="vertical"
                  margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
                >
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="category" width={130} tick={{ fontSize: 11, fill: "#6b7280" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb" }} />
                  <Bar dataKey="count" name="Jobs" fill="#3b82f6" radius={[0, 4, 4, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </>
          )}
        </div>

        {/* CDL class breakdown */}
        <div className="rounded-xl border border-brand-border bg-brand-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-heading text-sm font-bold text-brand-text">CDL Class Breakdown</h3>
            <span className="text-xs text-brand-text-muted">Jobs · Leads</span>
          </div>
          {!site || (site.cdlClassStats.length === 0 && site.leadCdlStats.length === 0) ? (
            <p className="py-6 text-center text-sm text-brand-text-muted">No CDL class data yet.</p>
          ) : (
            <ResponsiveContainer width="100%" height={160}>
              <BarChart
                data={(() => {
                  const classes = [...new Set([
                    ...(site?.cdlClassStats ?? []).map((s) => s.cdl_class),
                    ...(site?.leadCdlStats ?? []).map((s) => s.cdl_class),
                  ])];
                  const leadMap = new Map((site?.leadCdlStats ?? []).map((s) => [s.cdl_class, s.count]));
                  const jobMap = new Map((site?.cdlClassStats ?? []).map((s) => [s.cdl_class, s.count]));
                  return classes.map((c) => ({ class: c, jobs: jobMap.get(c) ?? 0, leads: leadMap.get(c) ?? 0 }));
                })()}
                margin={{ top: 0, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
                <XAxis dataKey="class" tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} width={36} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb" }} />
                <Legend iconSize={10} wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="jobs" name="Jobs" fill="#f97316" radius={[3, 3, 0, 0]} maxBarSize={24} />
                <Bar dataKey="leads" name="Leads" fill="#22c55e" radius={[3, 3, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </>
      )}

      {/* Google Search Console */}
      <div className="mb-6 rounded-xl border border-brand-border bg-brand-surface p-6">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-orange-light">
              <i className="ri-google-line text-xl text-brand-orange" />
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-brand-text">Google Search Console</h3>
              <p className="text-xs text-brand-text-muted">Track search rankings, impressions, and clicks</p>
            </div>
          </div>
          <button onClick={() => setShowGscSetup(!showGscSetup)}
            className="rounded-lg border border-brand-border px-3 py-1.5 text-xs font-semibold text-brand-text hover:border-brand-orange hover:text-brand-orange">
            {gscUrl ? "Change" : "Setup"}
          </button>
        </div>

        {showGscSetup && (
          <div className="mb-5 rounded-xl border border-brand-border bg-brand-bg p-5">
            <h4 className="text-sm font-bold text-brand-text mb-3">Connect Google Search Console</h4>
            <ol className="space-y-3 text-sm text-brand-text-secondary mb-4">
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-orange text-[10px] font-bold text-white">1</span>
                Go to <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer" className="text-brand-orange underline">search.google.com/search-console</a> and add <strong>{SITE_DOMAINS[activeSite]}</strong>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-orange text-[10px] font-bold text-white">2</span>
                Verify via HTML tag and submit sitemap: <code className="rounded bg-brand-border px-1 text-xs">https://{SITE_DOMAINS[activeSite]}/sitemap.xml</code>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-orange text-[10px] font-bold text-white">3</span>
                Paste your GSC property URL below
              </li>
            </ol>
            <div className="flex gap-2">
              <input type="url" value={gscInput} onChange={(e) => setGscInput(e.target.value)}
                placeholder="https://search.google.com/search-console/performance/..."
                className="flex-1 rounded-lg border border-brand-border bg-brand-surface px-3 py-2 text-xs text-brand-text outline-none focus:border-brand-orange" />
              <button onClick={saveGscUrl} className="rounded-lg bg-brand-orange px-4 py-2 text-xs font-bold text-white hover:bg-brand-orange-hover">Save</button>
            </div>
          </div>
        )}

        {gscUrl ? (
          <div className="space-y-3">
            <a href={gscUrl} target="_blank" rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-orange py-3 text-sm font-bold text-white hover:bg-brand-orange-hover">
              <i className="ri-external-link-line" /> Open Google Search Console
            </a>
            <div className="grid grid-cols-3 gap-3 text-center">
              {[
                { label: "Performance", desc: "Clicks, impressions, CTR", icon: "ri-bar-chart-line" },
                { label: "Coverage", desc: "Indexed vs non-indexed", icon: "ri-pages-line" },
                { label: "Sitemaps", desc: "Sitemap submission", icon: "ri-sitemap-line" },
              ].map((item) => (
                <a key={item.label} href={gscUrl} target="_blank" rel="noopener noreferrer"
                  className="rounded-lg border border-brand-border bg-brand-bg p-3 hover:border-brand-orange transition-colors">
                  <i className={`${item.icon} text-xl text-brand-orange`} />
                  <p className="mt-1.5 text-xs font-bold text-brand-text">{item.label}</p>
                  <p className="mt-0.5 text-[10px] text-brand-text-muted">{item.desc}</p>
                </a>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-brand-border bg-brand-bg p-8 text-center">
            <i className="ri-search-line text-3xl text-brand-text-muted" />
            <p className="mt-3 text-sm font-semibold text-brand-text">Not connected yet</p>
            <p className="mt-1 text-xs text-brand-text-muted max-w-sm mx-auto">
              Connect Google Search Console to track keywords and pages driving organic traffic to {SITE_DOMAINS[activeSite]}.
            </p>
            <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer"
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand-orange px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-orange-hover">
              <i className="ri-google-line" /> Open Google Search Console
            </a>
          </div>
        )}
      </div>

      {/* Quick links */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Sitemap", href: "/sitemap.xml", icon: "ri-sitemap-line", desc: "View XML sitemap" },
          { label: "Robots.txt", href: "/robots.txt", icon: "ri-robot-line", desc: "Crawler rules" },
          { label: "Blog", href: "/blog", icon: "ri-article-line", desc: "View live blog" },
          { label: "CDL Jobs TX", href: "/cdl-jobs/texas", icon: "ri-map-pin-line", desc: "State landing page" },
        ].map((link) => (
          <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-xl border border-brand-border bg-brand-surface p-4 transition-colors hover:border-brand-orange">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-orange-light">
              <i className={`${link.icon} text-brand-orange`} />
            </div>
            <div>
              <p className="text-sm font-bold text-brand-text">{link.label}</p>
              <p className="text-xs text-brand-text-muted">{link.desc}</p>
            </div>
          </a>
        ))}
      </div>
    </div>
  );
}
