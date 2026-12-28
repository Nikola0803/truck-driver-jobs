import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AnalyticsTabs from "./AnalyticsTabs";
import { useActiveSite } from "@/hooks/useActiveSite";

interface SessionRow {
  session_id: string;
  first_seen: string;
  last_seen: string;
  pageviews: number;
  paths: string | null;
  referrer_domain: string | null;
  utm_source: string | null;
  user_agent: string | null;
}

function getDevice(ua: string | null): { icon: string; label: string } {
  if (!ua) return { icon: "ri-computer-line", label: "Desktop" };
  if (/mobile|android|iphone/i.test(ua)) return { icon: "ri-smartphone-line", label: "Mobile" };
  if (/ipad|tablet/i.test(ua)) return { icon: "ri-tablet-line", label: "Tablet" };
  return { icon: "ri-computer-line", label: "Desktop" };
}

function formatRelative(iso: string): string {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export default function AnalyticsSessions() {
  const { site } = useActiveSite();
  const [searchParams] = useSearchParams();
  const days = parseInt(searchParams.get("days") ?? "30", 10);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);

  const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {} as Record<string, string>;

  useEffect(() => {
    setLoading(true);
    fetch(`/api/admin/analytics/sessions?days=${days}&site=${site}`, { headers: authHeaders })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => { if (d?.sessions) setSessions(d.sessions); })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [days, site]);

  return (
    <div className="p-6 md:p-8">
      <div className="mb-2">
        <h1 className="font-heading text-2xl font-bold text-brand-text">Analytics</h1>
        <p className="mt-1 text-sm text-brand-text-secondary">Platform performance · truckdriverjobs.co</p>
      </div>

      <AnalyticsTabs />

      <div className="rounded-xl border border-brand-border bg-brand-surface">
        <div className="border-b border-brand-border px-5 py-3 flex items-center justify-between">
          <h3 className="font-heading text-sm font-bold text-brand-text">Visitor Journeys</h3>
          <span className="text-xs text-brand-text-muted">{sessions.length} sessions · last {days} days</span>
        </div>

        {loading ? (
          <div className="flex h-48 items-center justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
          </div>
        ) : sessions.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-sm text-brand-text-muted">No sessions found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-brand-border">
                  <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Session</th>
                  <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Device</th>
                  <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Pages</th>
                  <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">First came from</th>
                  <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Paths visited</th>
                  <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Last seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {sessions.map((s) => {
                  const device = getDevice(s.user_agent);
                  const pathList = s.paths
                    ? s.paths.split(",").filter(Boolean).slice(0, 3).join(" → ")
                    : "—";
                  const source = s.utm_source || s.referrer_domain || "Direct";
                  return (
                    <tr key={s.session_id} className="hover:bg-brand-bg transition-colors">
                      <td className="px-4 py-2.5 font-mono text-brand-text-muted">
                        {s.session_id.slice(0, 8)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5 text-brand-text-muted">
                          <i className={device.icon} />
                          <span>{device.label}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-brand-text">{s.pageviews}</td>
                      <td className="px-4 py-2.5 text-brand-text-muted">{source}</td>
                      <td className="px-4 py-2.5 text-brand-text-muted max-w-[260px] truncate">{pathList}</td>
                      <td className="px-4 py-2.5 text-right text-brand-text-muted">{formatRelative(s.last_seen)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
