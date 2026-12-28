import { useEffect, useState, useRef } from "react";
import AnalyticsTabs from "./AnalyticsTabs";
import { useActiveSite } from "@/hooks/useActiveSite";

interface LiveEvent {
  event_type: string;
  session_id: string;
  path: string;
  referrer_domain: string | null;
  utm_source: string | null;
  user_agent: string | null;
  created_at: string;
}

interface LiveData {
  activeSessions: number;
  recentEvents: LiveEvent[];
  byPage: { path: string; viewers: number }[];
  bySource: { source: string; viewers: number }[];
}

function timeAgo(iso: string): string {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return `${diff}s ago`;
  return `${Math.floor(diff / 60)}m ago`;
}

function getDevice(ua: string | null): { icon: string; label: string } {
  if (!ua) return { icon: "ri-computer-line", label: "Desktop" };
  if (/mobile|android|iphone/i.test(ua)) return { icon: "ri-smartphone-line", label: "Mobile" };
  if (/ipad|tablet/i.test(ua)) return { icon: "ri-tablet-line", label: "Tablet" };
  return { icon: "ri-computer-line", label: "Desktop" };
}

function getSource(e: LiveEvent): string {
  return e.utm_source || e.referrer_domain || "Direct";
}

export default function AnalyticsLive() {
  const { site } = useActiveSite();
  const [data, setData] = useState<LiveData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string>;

  async function load() {
    try {
      const res = await fetch(`/api/admin/analytics/live?site=${site}`, { headers: authHeaders });
      if (res.ok) setData(await res.json());
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    load();
    intervalRef.current = setInterval(() => {
      load();
      setTick((t) => t + 1);
    }, 15000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [site]);

  const events = data?.recentEvents?.slice(0, 50) ?? [];

  return (
    <div className="p-6 md:p-8">
      <div className="mb-2">
        <h1 className="font-heading text-2xl font-bold text-brand-text">Analytics</h1>
        <p className="mt-1 text-sm text-brand-text-secondary">Platform performance · truckdriverjobs.co</p>
      </div>

      <AnalyticsTabs showDays={false} />

      {/* Stat cards */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-brand-border bg-brand-surface p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-brand-text-muted">Visitors Now</span>
            <div className="flex items-center gap-1.5">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
              </span>
              <span className="text-xs text-green-600 font-semibold">Live</span>
            </div>
          </div>
          <p className="font-heading text-3xl font-bold text-brand-text">
            {loading ? "—" : (data?.activeSessions ?? 0)}
          </p>
          <p className="mt-1 text-xs text-brand-text-muted">active in last 5 min</p>
        </div>

        <div className="rounded-xl border border-brand-border bg-brand-surface p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-brand-text-muted">Events (30 min)</span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-orange-light">
              <i className="ri-pulse-line text-sm text-brand-orange" />
            </div>
          </div>
          <p className="font-heading text-3xl font-bold text-brand-text">
            {loading ? "—" : (data?.recentEvents?.length ?? 0)}
          </p>
          <p className="mt-1 text-xs text-brand-text-muted">pageviews & events</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Event log */}
        <div className="lg:col-span-2 rounded-xl border border-brand-border bg-brand-surface">
          <div className="border-b border-brand-border px-5 py-3 flex items-center justify-between">
            <h3 className="font-heading text-sm font-bold text-brand-text">Live Event Log</h3>
            <span className="text-xs text-brand-text-muted">Auto-refreshes every 15s</span>
          </div>
          {loading ? (
            <div className="flex h-48 items-center justify-center">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
            </div>
          ) : events.length === 0 ? (
            <div className="flex h-48 items-center justify-center text-sm text-brand-text-muted">No recent events.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-brand-border">
                    <th className="px-4 py-2 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Session</th>
                    <th className="px-4 py-2 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Page</th>
                    <th className="px-4 py-2 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Source</th>
                    <th className="px-4 py-2 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Device</th>
                    <th className="px-4 py-2 text-right font-semibold text-brand-text-muted uppercase tracking-wider">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-border">
                  {events.map((e, i) => {
                    const device = getDevice(e.user_agent);
                    return (
                      <tr key={i} className="hover:bg-brand-bg transition-colors">
                        <td className="px-4 py-2 font-mono text-brand-text-muted">
                          {e.session_id ? e.session_id.slice(0, 8) : "—"}
                        </td>
                        <td className="px-4 py-2 max-w-[200px] truncate text-brand-text">{e.path ?? "/"}</td>
                        <td className="px-4 py-2 text-brand-text-muted">{getSource(e)}</td>
                        <td className="px-4 py-2">
                          <i className={`${device.icon} text-brand-text-muted`} title={device.label} />
                        </td>
                        <td className="px-4 py-2 text-right text-brand-text-muted">{timeAgo(e.created_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right sidebar */}
        <div className="space-y-4">
          {/* Pages right now */}
          <div className="rounded-xl border border-brand-border bg-brand-surface p-5">
            <h3 className="mb-3 font-heading text-sm font-bold text-brand-text">Pages Right Now</h3>
            {!data?.byPage?.length ? (
              <p className="text-xs text-brand-text-muted">No active pages.</p>
            ) : (
              <div className="space-y-1.5">
                {data.byPage.map((p) => (
                  <div key={p.path} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-brand-text max-w-[75%]">{p.path}</span>
                    <span className="shrink-0 font-semibold text-brand-text">{p.viewers}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sources right now */}
          <div className="rounded-xl border border-brand-border bg-brand-surface p-5">
            <h3 className="mb-3 font-heading text-sm font-bold text-brand-text">Sources Right Now</h3>
            {!data?.bySource?.length ? (
              <p className="text-xs text-brand-text-muted">No active sources.</p>
            ) : (
              <div className="space-y-1.5">
                {data.bySource.map((s) => (
                  <div key={s.source} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-brand-text max-w-[75%]">{s.source}</span>
                    <span className="shrink-0 font-semibold text-brand-text">{s.viewers}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
