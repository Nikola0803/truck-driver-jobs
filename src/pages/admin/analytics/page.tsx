import { useEffect, useState, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AnalyticsTabs from "./AnalyticsTabs";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend,
} from "recharts";
import { db } from "@/lib/db";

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

export default function AnalyticsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const days = parseInt(searchParams.get("days") ?? "30", 10);
  const setDays = (d: number) => setSearchParams((prev) => { const n = new URLSearchParams(prev); n.set("days", String(d)); return n; });
  const [site, setSite] = useState<SiteAnalytics | null>(null);
  const [siteLoading, setSiteLoading] = useState(true);
  const [platform, setPlatform] = useState<PlatformStats>({ totalJobs: 0, activeJobs: 0, totalLeads: 0, leadsLast30: 0, leadsLast7: 0 });
  const [chartMetric, setChartMetric] = useState<ChartMetric>("visitors");
  const [sourceTab, setSourceTab] = useState<SourceTab>("referrer");
  const [pageTab, setPageTab] = useState<PageTab>("all");
  const [gscUrl, setGscUrl] = useState(() => { try { return localStorage.getItem("gsc_property_url") || ""; } catch { return ""; } });
  const [gscInput, setGscInput] = useState("");
  const [showGscSetup, setShowGscSetup] = useState(false);

  const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string>;

  const loadSite = useCallback(async () => {
    setSiteLoading(true);
    try {
      const res = await fetch(`/api/admin/analytics/site?days=${days}`, { headers: authHeaders });
      if (res.ok) setSite(await res.json());
    } catch (e) { console.error(e); }
    finally { setSiteLoading(false); }
  }, [days]);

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

  // Merge byDay + leadsByDay into unified chart data
  const chartData = (() => {
    if (!site) return [];
    const leadMap = new Map<string, number>();
    for (const l of site.leadsByDay) leadMap.set(l.day, l.leads);
    return site.byDay.map((d) => ({
      day: d.day.slice(5), // MM-DD
      visitors: d.visitors,
      pageviews: d.pageviews,
      leads: leadMap.get(d.day) ?? 0,
    }));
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
    try { localStorage.setItem("gsc_property_url", url); } catch {}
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
          <p className="mt-1 text-sm text-brand-text-secondary">Platform performance · truckdriverjobs.co</p>
        </div>
        <Link to="/admin/leads" className="rounded-lg border border-brand-border px-4 py-2 text-xs font-semibold text-brand-text hover:border-brand-orange hover:text-brand-orange">
          All Leads
        </Link>
      </div>

      <AnalyticsTabs />

      {/* Stat cards */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Unique Visitors" value={(site?.visitors ?? 0).toLocaleString()} sub={`last ${days} days`} icon="ri-user-line" />
        <StatCard label="Page Views" value={(site?.pageviews ?? 0).toLocaleString()} sub={`${(site && site.visitors ? (site.pageviews / site.visitors).toFixed(1) : "—")} pages/visitor`} icon="ri-pages-line" />
        <StatCard label="Leads (Period)" value={(site?.totalLeads ?? 0).toLocaleString()} sub={`last ${days} days`} icon="ri-user-add-line" />
        <StatCard label="Leads This Week" value={platform.leadsLast7.toLocaleString()} sub="last 7 days" icon="ri-line-chart-line" />
        <StatCard label="Active Jobs" value={platform.activeJobs.toLocaleString()} sub={`${platform.totalJobs.toLocaleString()} total`} icon="ri-briefcase-line" />
        <StatCard label="Direct Traffic" value={(site?.directVisits ?? 0).toLocaleString()} sub="no referrer" icon="ri-compass-line" />
      </div>

      {/* Main chart */}
      <div className="mb-6 rounded-xl border border-brand-border bg-brand-surface p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-heading text-sm font-bold text-brand-text">Traffic &amp; Leads Over Time</h3>
          <div className="flex gap-1">
            {METRIC_OPTS.map((m) => (
              <button key={m.key} onClick={() => setChartMetric(m.key)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  chartMetric === m.key
                    ? "border-brand-orange bg-brand-orange-light text-brand-orange"
                    : "border-brand-border text-brand-text-muted hover:text-brand-text"
                }`}>
                {m.label}
              </button>
            ))}
          </div>
        </div>
        {siteLoading ? (
          <div className="flex h-48 items-center justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
          </div>
        ) : chartData.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-sm text-brand-text-muted">No data for this period yet.</div>
        ) : (
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={activeMetric.color} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={activeMetric.color} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} minTickGap={20} />
              <YAxis width={40} tick={{ fontSize: 11, fill: "#9ca3af" }} axisLine={false} tickLine={false} />
              <Tooltip
                contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb" }}
                labelStyle={{ fontWeight: 600 }}
              />
              <Area
                type="monotone"
                dataKey={chartMetric}
                name={activeMetric.label}
                stroke={activeMetric.color}
                fill="url(#areaFill)"
                strokeWidth={2}
                dot={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Panels row 1: Sources + Pages */}
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Panel
          title="Traffic Sources"
          tabs={[{ label: "Referrers", key: "referrer" }, { label: "UTM", key: "utm" }]}
          activeTab={sourceTab}
          onTab={(k) => setSourceTab(k as SourceTab)}
          rows={sourceRows.map((r) => ({ key: r.key, value: r.value }))}
          total={site?.visitors ?? 1}
          extraLabel="Visits"
          empty="No referrer data yet — mostly direct traffic."
        />
        <Panel
          title="Top Pages"
          tabs={[{ label: "All Pages", key: "all" }, { label: "Job Views", key: "jobs" }]}
          activeTab={pageTab}
          onTab={(k) => setPageTab(k as PageTab)}
          rows={pageRows.map((r) => ({ key: r.key, value: r.value, extra: r.extra }))}
          total={site?.pageviews ?? 1}
          extraLabel="Views"
          empty="No page views yet."
        />
      </div>

      {/* Panels row 2: Job categories + CDL class */}
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        {/* Job categories bar chart — driving vs office separated */}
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
      </div>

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
                Go to <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer" className="text-brand-orange underline">search.google.com/search-console</a> and add <strong>truckdriverjobs.co</strong>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-orange text-[10px] font-bold text-white">2</span>
                Verify via HTML tag and submit sitemap: <code className="rounded bg-brand-border px-1 text-xs">https://truckdriverjobs.co/sitemap.xml</code>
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
              Connect Google Search Console to track keywords and pages driving organic traffic to truckdriverjobs.co.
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
