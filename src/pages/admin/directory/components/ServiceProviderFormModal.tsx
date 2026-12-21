import { useState } from "react";
import { db } from "@/lib/db";

export const SERVICE_CATEGORIES = [
  "ELD & Telematics",
  "Factoring & Finance",
  "Insurance",
  "Dispatch Services",
  "Safety & Compliance Training",
  "Background Checks & Drug Testing",
  "Fuel Cards",
  "Load Boards & Freight Matching",
  "Maintenance & Parts",
  "Recruiting & Staffing",
  "Legal & DOT Consulting",
  "Other",
];

interface ServiceProviderFormProps {
  provider?: any;
  onClose: () => void;
  onSave: () => void;
}

export default function ServiceProviderFormModal({ provider, onClose, onSave }: ServiceProviderFormProps) {
  const [name, setName] = useState(provider?.name || "");
  const [category, setCategory] = useState(provider?.category || SERVICE_CATEGORIES[0]);
  const [description, setDescription] = useState(provider?.description || "");
  const [websiteUrl, setWebsiteUrl] = useState(provider?.website_url || "");
  const [logoUrl, setLogoUrl] = useState(provider?.logo_url || "");
  const [city, setCity] = useState(provider?.city || "");
  const [state, setState] = useState(provider?.state || "");
  const [featured, setFeatured] = useState(provider?.featured || false);
  const [status, setStatus] = useState(provider?.status || "active");
  const [saving, setSaving] = useState(false);

  const isEdit = !!provider;

  const handleSave = async () => {
    if (!name.trim() || !category.trim()) return;
    setSaving(true);

    const payload = {
      name: name.trim(),
      category,
      description: description.trim() || null,
      website_url: websiteUrl.trim() || null,
      logo_url: logoUrl.trim() || null,
      city: city.trim() || null,
      state: state.trim() || null,
      featured,
      status,
      updated_at: new Date().toISOString(),
    };

    if (isEdit) {
      await db.from("service_providers").update(payload).eq("id", provider.id);
    } else {
      await db.from("service_providers").insert({ ...payload, created_at: new Date().toISOString() });
    }

    setSaving(false);
    onSave();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12">
      <div className="w-full max-w-2xl rounded-2xl border border-brand-border bg-brand-surface">
        <div className="flex items-center justify-between border-b border-brand-border px-6 py-4">
          <h2 className="font-heading text-xl font-bold text-foreground-950">
            {isEdit ? "Edit Service Provider" : "New Service Provider"}
          </h2>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand-border text-foreground-500 transition-colors hover:border-accent-400 hover:text-accent-600"
          >
            <i className="ri-close-line" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5 max-h-[70vh] overflow-y-auto">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Company Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. RTS Carrier Factoring"
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400"
              >
                {SERVICE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="What this company does for trucking businesses..."
              className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400 resize-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Website URL</label>
              <input
                type="text"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Logo URL</label>
              <input
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">State</label>
              <input
                type="text"
                value={state}
                onChange={(e) => setState(e.target.value)}
                placeholder="e.g. TX"
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={featured}
              onChange={(e) => setFeatured(e.target.checked)}
              className="h-4 w-4 rounded border-brand-border accent-accent-500"
            />
            <span className="text-sm font-semibold text-foreground-700">Featured Listing</span>
          </label>
        </div>

        <div className="flex justify-end gap-3 border-t border-brand-border px-6 py-4">
          <button
            onClick={onClose}
            className="rounded-lg border border-brand-border px-4 py-2.5 text-sm font-semibold text-foreground-600 transition-colors hover:border-foreground-400 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !name.trim()}
            className="rounded-lg bg-accent-500 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {saving ? "Saving..." : isEdit ? "Update Listing" : "Create Listing"}
          </button>
        </div>
      </div>
    </div>
  );
}
