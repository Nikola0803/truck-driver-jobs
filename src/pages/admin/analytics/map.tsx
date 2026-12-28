import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AnalyticsTabs from "./AnalyticsTabs";
import { countryName, countryFlag } from "./countryNames";

interface GeoRow {
  key?: string;
  country?: string;
  city?: string;
  visitors: number;
  visits: number;
}

interface MapData {
  countries: GeoRow[];
  cities: GeoRow[];
  unknownVisitors: number;
}

export default function AnalyticsMap() {
  const [searchParams] = useSearchParams();
  const days = parseInt(searchParams.get("days") ?? "30", 10);
  // Set by the workspace switcher once more than one site reports into this
  // admin; omitted (or "all") combines every site's events.
  const site = searchParams.get("site");
  const [data, setData] = useState<MapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeCountry, setActiveCountry] = useState<string | null>(null);

  const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ days: String(days) });
    if (site) params.set("site", site);
    fetch(`/api/admin/analytics/map?${params}`, { headers: authHeaders })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) { setData(d); setActiveCountry(d.countries[0]?.key ?? null); } })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [days, site]);

  const countries = data?.countries ?? [];
  const totalCountryVisitors = countries.reduce((a, c) => a + c.visitors, 0);
  const maxCountry = countries[0]?.visitors ?? 1;
  const cities = (data?.cities ?? []).filter((c) => !activeCountry || c.country === activeCountry);
  const maxCity = Math.max(1, ...cities.map((c) => c.visitors));

  return (
    <div className="p-6 md:p-8">
      <div className="mb-2">
        <h1 className="font-heading text-2xl font-bold text-brand-text">Analytics</h1>
        <p className="mt-1 text-sm text-brand-text-secondary">
          Platform performance · truckdriverjobs.co · where visitors come from, by country and city
        </p>
      </div>

      <AnalyticsTabs />

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
        </div>
      ) : countries.length === 0 ? (
        <div className="rounded-xl border border-brand-border bg-brand-surface flex h-48 items-center justify-center text-sm text-brand-text-muted">
          No geo data yet — it starts populating as new visits come in.
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-xl border border-brand-border bg-brand-surface">
            <div className="border-b border-brand-border px-5 py-3">
              <h3 className="font-heading text-sm font-bold text-brand-text">Countries</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-brand-border">
                    <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">Country</th>
                    <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Visitors</th>
                    <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Share</th>
                    <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider w-28">Bar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-border">
                  {countries.map((c) => (
                    <tr
                      key={c.key}
                      onClick={() => setActiveCountry(c.key ?? null)}
                      className={`cursor-pointer transition-colors hover:bg-brand-bg ${activeCountry === c.key ? "bg-brand-bg" : ""}`}
                    >
                      <td className="px-4 py-2.5 font-medium text-brand-text">
                        <span className="mr-1.5">{countryFlag(c.key ?? "")}</span>
                        {countryName(c.key ?? "")}
                      </td>
                      <td className="px-4 py-2.5 text-right text-brand-text">{c.visitors.toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right text-brand-text-muted">
                        {totalCountryVisitors > 0 ? `${Math.round((c.visitors / totalCountryVisitors) * 100)}%` : "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="h-1.5 w-full rounded-full bg-brand-bg overflow-hidden">
                          <div
                            className="h-full rounded-full bg-brand-orange"
                            style={{ width: `${Math.round((c.visitors / maxCountry) * 100)}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data && data.unknownVisitors > 0 && (
              <p className="border-t border-brand-border px-4 py-2 text-[11px] text-brand-text-muted">
                {data.unknownVisitors.toLocaleString()} visitor(s) in range couldn't be geolocated.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-brand-border bg-brand-surface">
            <div className="border-b border-brand-border px-5 py-3">
              <h3 className="font-heading text-sm font-bold text-brand-text">
                Cities{activeCountry ? ` — ${countryName(activeCountry)}` : ""}
              </h3>
            </div>
            {cities.length === 0 ? (
              <div className="flex h-32 items-center justify-center text-sm text-brand-text-muted">
                No city-level data for this country yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-brand-border">
                      <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider">City</th>
                      <th className="px-4 py-3 text-right font-semibold text-brand-text-muted uppercase tracking-wider">Visitors</th>
                      <th className="px-4 py-3 text-left font-semibold text-brand-text-muted uppercase tracking-wider w-28">Bar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border">
                    {cities.map((c) => (
                      <tr key={`${c.country}-${c.city}`} className="hover:bg-brand-bg transition-colors">
                        <td className="px-4 py-2.5 font-medium text-brand-text">{c.city}</td>
                        <td className="px-4 py-2.5 text-right text-brand-text">{c.visitors.toLocaleString()}</td>
                        <td className="px-4 py-2.5">
                          <div className="h-1.5 w-full rounded-full bg-brand-bg overflow-hidden">
                            <div
                              className="h-full rounded-full bg-brand-orange"
                              style={{ width: `${Math.round((c.visitors / maxCity) * 100)}%` }}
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
      )}
    </div>
  );
}
