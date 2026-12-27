import { useState, useEffect, useCallback } from "react";
import { db } from "@/lib/db";
import ServiceProviderFormModal from "./components/ServiceProviderFormModal";
import ServiceRequestsPanel from "./components/ServiceRequestsPanel";

export default function DirectoryManager() {
  const [tab, setTab] = useState<"listings" | "requests">("listings");
  const [providers, setProviders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingProvider, setEditingProvider] = useState<any>(null);
  const [search, setSearch] = useState("");

  const loadProviders = useCallback(() => {
    setLoading(true);
    db.from("service_providers").select("*").order("name", { ascending: true }).then(({ data }) => {
      setProviders(data ?? []);
      setLoading(false);
    });
  }, []);

  useEffect(() => { loadProviders(); }, [loadProviders]);

  const handleNew = () => {
    setEditingProvider(null);
    setShowForm(true);
  };

  const handleEdit = (p: any) => {
    setEditingProvider(p);
    setShowForm(true);
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this service provider permanently?")) return;
    await db.from("service_providers").delete().eq("id", id);
    loadProviders();
  };

  const handleToggleFeatured = async (p: any) => {
    await db.from("service_providers").update({ featured: !p.featured, updated_at: new Date().toISOString() }).eq("id", p.id);
    loadProviders();
  };

  const filtered = search.trim()
    ? providers.filter((p: any) =>
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        (p.category ?? "").toLowerCase().includes(search.toLowerCase())
      )
    : providers;

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground-950">Services Directory</h1>
          <p className="mt-1 text-sm text-foreground-600">
            {tab === "listings"
              ? `${providers.length} listings. Trucking-industry service providers (ELD, factoring, insurance, dispatch services, etc.) — not carriers, so no driver leads leak to competitors.`
              : "Leads from visitors looking for a service. Review, approve, and unlock requests here."}
          </p>
        </div>
        {tab === "listings" && (
          <button
            onClick={handleNew}
            className="rounded-lg bg-accent-500 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-accent-600 whitespace-nowrap"
          >
            + New Listing
          </button>
        )}
      </div>

      <div className="mb-6 flex gap-2 border-b border-brand-border">
        <button
          onClick={() => setTab("listings")}
          className={`px-4 py-2.5 text-sm font-bold transition-colors ${tab === "listings" ? "border-b-2 border-accent-500 text-accent-600" : "text-foreground-500 hover:text-foreground-900"}`}
        >
          Listings
        </button>
        <button
          onClick={() => setTab("requests")}
          className={`px-4 py-2.5 text-sm font-bold transition-colors ${tab === "requests" ? "border-b-2 border-accent-500 text-accent-600" : "text-foreground-500 hover:text-foreground-900"}`}
        >
          Requests
        </button>
      </div>

      {tab === "requests" ? (
        <ServiceRequestsPanel />
      ) : (
        <>
      <div className="mb-6">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or category..."
          className="w-full rounded-lg border border-brand-border bg-brand-surface px-4 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400 sm:w-80"
        />
      </div>

      <div className="rounded-xl border border-brand-border bg-brand-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-brand-border bg-background-50">
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Company</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Category</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Location</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Status</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Featured</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p: any) => (
                <tr key={p.id} className="border-b border-brand-border/50 last:border-0 hover:bg-background-50">
                  <td className="px-5 py-3">
                    <p className="text-sm font-bold text-foreground-950">{p.name}</p>
                    {p.website_url && (
                      <a href={p.website_url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-accent-500 hover:underline">
                        {p.website_url.replace(/^https?:\/\//, "")}
                      </a>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <span className="rounded-md bg-background-100 px-2 py-0.5 text-xs font-semibold text-foreground-600">{p.category}</span>
                  </td>
                  <td className="px-5 py-3 text-sm text-foreground-600">
                    {[p.city, p.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-5 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      p.status === "active" ? "bg-green-50 text-green-600" : "bg-foreground-50 text-foreground-400"
                    }`}>
                      {p.status}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <button
                      onClick={() => handleToggleFeatured(p)}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase transition-colors ${
                        p.featured ? "bg-yellow-50 text-yellow-600" : "bg-foreground-50 text-foreground-400 hover:text-yellow-600"
                      }`}
                    >
                      {p.featured ? "Featured" : "Regular"}
                    </button>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex gap-1">
                      <button
                        onClick={() => handleEdit(p)}
                        className="rounded-md border border-brand-border px-2 py-1 text-xs font-semibold text-foreground-600 transition-colors hover:border-accent-400 hover:text-accent-600 whitespace-nowrap"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDelete(p.id)}
                        className="rounded-md border border-brand-border px-2 py-1 text-xs font-semibold text-foreground-600 transition-colors hover:border-red-400 hover:text-red-500"
                      >
                        <i className="ri-delete-bin-line" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm text-foreground-500">
                    No service providers yet. Add ELD, factoring, insurance, dispatch, or compliance companies here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showForm && (
        <ServiceProviderFormModal
          provider={editingProvider}
          onClose={() => { setShowForm(false); setEditingProvider(null); }}
          onSave={() => { setShowForm(false); setEditingProvider(null); loadProviders(); }}
        />
      )}
      </>
      )}
    </div>
  );
}
