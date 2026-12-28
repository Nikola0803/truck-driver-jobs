import { useEffect, useState } from "react";
import Navbar from "@/components/feature/Navbar";
import Footer from "@/components/feature/Footer";
import SeoHead from "@/components/feature/SeoHead";
import { db } from "@/lib/db";
import SITE_URL from "@/lib/siteUrl";
import { track } from "@/lib/analytics";
import ServiceRequestModal from "./components/ServiceRequestModal";

interface OpenRequest {
  id: number;
  category: string;
  description: string | null;
  city: string | null;
  state: string | null;
  created_at: string;
}

interface ServiceProvider {
  id: number;
  name: string;
  category: string;
  description: string | null;
  website_url: string | null;
  logo_url: string | null;
  city: string | null;
  state: string | null;
  featured: boolean;
  status: string;
}

const pageDescription =
  "Directory of trucking-industry service providers — ELD & telematics, factoring, insurance, dispatch services, safety & compliance training, and more. Carriers and fleets only, no driver job leads.";

export default function Directory() {
  const [providers, setProviders] = useState<ServiceProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState("All");
  const [openRequests, setOpenRequests] = useState<OpenRequest[]>([]);
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    db.from("service_providers")
      .select("*")
      .eq("status", "active")
      .order("featured", { ascending: false })
      .order("name", { ascending: true })
      .then(({ data }) => {
        setProviders((data ?? []) as ServiceProvider[]);
        setLoading(false);
      });
    fetch("/api/service-requests/public").then((r) => r.json()).then(setOpenRequests).catch(() => {});
  }, []);

  const categories = ["All", ...Array.from(new Set(providers.map((p) => p.category)))];
  const byCategory = activeCategory === "All" ? providers : providers.filter((p) => p.category === activeCategory);
  const q = search.trim().toLowerCase();
  const filtered = q
    ? byCategory.filter((p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description ?? "").toLowerCase().includes(q) ||
        (p.city ?? "").toLowerCase().includes(q) ||
        (p.state ?? "").toLowerCase().includes(q)
      )
    : byCategory;

  const grouped = filtered.reduce<Record<string, ServiceProvider[]>>((acc, p) => {
    if (!acc[p.category]) acc[p.category] = [];
    acc[p.category].push(p);
    return acc;
  }, {});

  return (
    <div className="min-h-screen bg-brand-bg font-sans text-brand-text">
      <SeoHead
        title="Trucking Industry Services Directory — ELD, Factoring, Insurance & More"
        description={pageDescription}
        keywords="trucking services directory, ELD providers, truck factoring companies, trucking insurance, dispatch services, DOT compliance consultants"
        canonicalUrl={`${SITE_URL}/directory`}
        jsonLd={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          "itemListElement": providers.slice(0, 50).map((p, i) => ({
            "@type": "ListItem",
            "position": i + 1,
            "item": {
              "@type": "Organization",
              "name": p.name,
              "description": p.description ?? undefined,
              "url": p.website_url ?? undefined,
            },
          })),
        }}
      />
      <Navbar />

      <section className="px-6 pt-10 pb-6 md:px-10 md:pt-16">
        <div className="mx-auto max-w-5xl text-center">
          <h1 className="font-heading text-3xl font-bold text-brand-text md:text-4xl">
            Trucking Industry <span className="text-brand-orange">Services Directory</span>
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-brand-text-secondary md:text-base">
            Vetted companies that serve carriers and fleets — ELD & telematics, factoring, insurance,
            dispatch services, safety & compliance training, and more. This directory lists{" "}
            <span className="font-semibold text-brand-text">service providers only</span>, not trucking
            carriers, so it never routes driver leads to a competing fleet.
          </p>
          <button
            onClick={() => setShowRequestModal(true)}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-brand-orange px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-brand-orange-hover"
          >
            <i className="ri-add-line" /> Request a Service
          </button>
        </div>
      </section>

      {openRequests.length > 0 && (
        <div className="mx-auto max-w-6xl px-4 pb-4 md:px-10">
          <div className="rounded-2xl border border-brand-border bg-brand-surface p-5">
            <h2 className="mb-3 font-heading text-lg font-bold text-brand-text">Open Requests</h2>
            <p className="mb-4 text-xs text-brand-text-secondary">
              Verified carriers currently looking for a provider. Reach out through TruckDriverJobs.co to connect.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {openRequests.map((r) => (
                <div key={r.id} className="rounded-lg border border-brand-border bg-brand-bg p-4">
                  <p className="text-sm font-bold text-brand-text">{r.category}</p>
                  {(r.city || r.state) && (
                    <p className="text-xs text-brand-text-muted">{[r.city, r.state].filter(Boolean).join(", ")}</p>
                  )}
                  {r.description && <p className="mt-2 line-clamp-2 text-xs text-brand-text-secondary">{r.description}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-6xl px-4 pb-16 md:px-10">
        {!loading && providers.length > 0 && (
          <div className="mx-auto mb-6 max-w-md">
            <div className="relative">
              <i className="ri-search-line absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-text-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search providers by name, service, or location..."
                className="w-full rounded-lg border border-brand-border bg-brand-surface py-2.5 pl-10 pr-3 text-sm text-brand-text placeholder-brand-text-muted outline-none transition-colors focus:border-brand-orange"
              />
            </div>
          </div>
        )}
        {!loading && categories.length > 1 && (
          <div className="mb-8 flex flex-wrap justify-center gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                  activeCategory === cat
                    ? "bg-brand-orange text-white"
                    : "border border-brand-border bg-brand-surface text-brand-text-secondary hover:border-brand-orange/30 hover:text-brand-text"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
          </div>
        ) : providers.length === 0 ? (
          <div className="rounded-2xl border border-brand-border bg-brand-surface p-10 text-center">
            <h3 className="text-lg font-bold text-brand-text">Directory coming soon</h3>
            <p className="mt-2 text-sm text-brand-text-secondary">
              We're onboarding trucking service providers. Check back soon.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-brand-border bg-brand-surface p-10 text-center">
            <h3 className="text-lg font-bold text-brand-text">No matches</h3>
            <p className="mt-2 text-sm text-brand-text-secondary">
              Try a different search term or category.
            </p>
          </div>
        ) : (
          Object.entries(grouped).map(([category, items]) => (
            <div key={category} className="mb-10">
              <h2 className="mb-4 font-heading text-xl font-bold text-brand-text">{category}</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((p) => (
                  <div
                    key={p.id}
                    className={`rounded-xl border bg-brand-surface p-5 ${
                      p.featured ? "border-brand-orange/40 ring-1 ring-brand-orange/10" : "border-brand-border"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {p.logo_url ? (
                        <img src={p.logo_url} alt={p.name} className="h-10 w-10 rounded-lg object-contain" />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-orange-light">
                          <i className="ri-building-2-line text-brand-orange" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-brand-text">{p.name}</p>
                        {(p.city || p.state) && (
                          <p className="text-xs text-brand-text-muted">{[p.city, p.state].filter(Boolean).join(", ")}</p>
                        )}
                      </div>
                      {p.featured && (
                        <span className="ml-auto shrink-0 rounded-full bg-brand-orange-light px-2 py-0.5 text-[10px] font-bold text-brand-orange">
                          Featured
                        </span>
                      )}
                    </div>
                    {p.description && (
                      <p className="mt-3 line-clamp-3 text-sm text-brand-text-secondary">{p.description}</p>
                    )}
                    {p.website_url && (
                      <a
                        href={p.website_url}
                        target="_blank"
                        rel="noopener noreferrer sponsored"
                        onClick={() => track("directory_provider_click", { provider_id: p.id, provider: p.name, category: p.category })}
                        className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-orange hover:underline"
                      >
                        Visit website <i className="ri-arrow-right-up-line" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      <Footer />
      {showRequestModal && <ServiceRequestModal onClose={() => setShowRequestModal(false)} />}
    </div>
  );
}
