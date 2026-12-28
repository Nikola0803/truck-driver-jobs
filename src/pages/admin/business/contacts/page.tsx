import { useState, useEffect } from "react";
import { db } from "@/lib/db";
import { useActiveSite, SITE_LABELS } from "@/hooks/useActiveSite";
import ContactFormModal from "./components/ContactFormModal";

const TYPE_LABELS: Record<string, string> = {
  enquiry: "Enquiry",
  support: "Support",
  press: "Press",
  partner: "Partner",
  advertiser: "Advertiser",
};

const STATUS_COLORS: Record<string, string> = {
  new: "bg-blue-100 text-blue-700",
  in_progress: "bg-yellow-100 text-yellow-700",
  resolved: "bg-green-100 text-green-700",
  archived: "bg-gray-100 text-gray-500",
};

export default function BusinessContacts() {
  const { site } = useActiveSite();
  const [contacts, setContacts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingContact, setEditingContact] = useState<any>(null);

  const loadContacts = () => {
    setLoading(true);
    db.from("business_contacts").select("*").eq("site", site).order("created_at", { ascending: false }).then(({ data }) => {
      setContacts(data ?? []);
      setLoading(false);
    });
  };

  useEffect(() => { loadContacts(); }, [site]);

  const handleNew = () => {
    setEditingContact(null);
    setShowForm(true);
  };

  const handleEdit = (c: any) => {
    setEditingContact(c);
    setShowForm(true);
  };

  const handleFormClose = () => {
    setShowForm(false);
    setEditingContact(null);
  };

  const handleFormSave = () => {
    setShowForm(false);
    setEditingContact(null);
    loadContacts();
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this contact?")) return;
    await db.from("business_contacts").delete().eq("id", id);
    loadContacts();
  };

  const filtered = contacts.filter((c) => {
    const matchType = typeFilter === "all" || c.type === typeFilter;
    const q = search.toLowerCase();
    const matchSearch =
      !q ||
      c.name?.toLowerCase().includes(q) ||
      c.email?.toLowerCase().includes(q) ||
      c.company?.toLowerCase().includes(q);
    return matchType && matchSearch;
  });

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground-950">Business Contacts</h1>
          <p className="mt-1 text-sm text-foreground-600">
            {contacts.length} enquiries, support requests, press and partner contacts for {SITE_LABELS[site]} — separate from driver leads.
          </p>
        </div>
        <button
          onClick={handleNew}
          className="rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-primary-600 whitespace-nowrap"
        >
          + Add Contact
        </button>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl border border-brand-border bg-brand-surface p-1 w-fit">
          {["all", ...Object.keys(TYPE_LABELS)].map((t) => (
            <button
              key={t}
              onClick={() => setTypeFilter(t)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors capitalize ${
                typeFilter === t ? "bg-primary-500 text-white" : "text-foreground-600 hover:text-foreground-950"
              }`}
            >
              {t === "all" ? "All" : TYPE_LABELS[t]}
            </button>
          ))}
        </div>
        <input
          type="text"
          placeholder="Search name, email, company..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-64 rounded-lg border border-brand-border bg-brand-surface px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
        />
      </div>

      <div className="rounded-xl border border-brand-border bg-brand-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-brand-border bg-background-50">
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Name</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Company</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Type</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Channel</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Status</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Received</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id} className="border-b border-brand-border/50 last:border-0 hover:bg-background-50">
                  <td className="px-5 py-3">
                    <p className="text-sm font-bold text-foreground-950">{c.name}</p>
                    <p className="text-xs text-foreground-500">{c.email || c.phone || "—"}</p>
                  </td>
                  <td className="px-5 py-3 text-sm text-foreground-700">{c.company || "—"}</td>
                  <td className="px-5 py-3 text-sm text-foreground-700 capitalize">{TYPE_LABELS[c.type] || c.type}</td>
                  <td className="px-5 py-3 text-sm text-foreground-700">{c.channel || "—"}</td>
                  <td className="px-5 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_COLORS[c.status] || "bg-gray-100 text-gray-600"}`}>
                      {c.status?.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-xs text-foreground-500">
                    {c.created_at ? new Date(c.created_at).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      <button onClick={() => handleEdit(c)} className="text-xs font-semibold text-primary-600 hover:underline">
                        Edit
                      </button>
                      <button onClick={() => handleDelete(c.id)} className="text-xs font-semibold text-red-500 hover:underline">
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-foreground-500">
                    No contacts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showForm && (
        <ContactFormModal contact={editingContact} site={site} onClose={handleFormClose} onSave={handleFormSave} />
      )}
    </div>
  );
}
