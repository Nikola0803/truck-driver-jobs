import { useState, useEffect } from "react";
import { db } from "@/lib/db";
import { useActiveSite, SITE_LABELS } from "@/hooks/useActiveSite";
import CampaignFormModal from "./components/CampaignFormModal";

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-gray-100 text-gray-600",
  active: "bg-green-100 text-green-700",
  paused: "bg-yellow-100 text-yellow-700",
  completed: "bg-blue-100 text-blue-700",
};

function money(cents: number) {
  return `$${((cents ?? 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function OutreachCampaigns() {
  const { site } = useActiveSite();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [channelFilter, setChannelFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState<any>(null);

  const loadCampaigns = () => {
    setLoading(true);
    db.from("outreach_campaigns").select("*").eq("site", site).order("created_at", { ascending: false }).then(({ data }) => {
      setCampaigns(data ?? []);
      setLoading(false);
    });
  };

  useEffect(() => { loadCampaigns(); }, [site]);

  const handleNew = () => {
    setEditingCampaign(null);
    setShowForm(true);
  };

  const handleEdit = (c: any) => {
    setEditingCampaign(c);
    setShowForm(true);
  };

  const handleFormClose = () => {
    setShowForm(false);
    setEditingCampaign(null);
  };

  const handleFormSave = () => {
    setShowForm(false);
    setEditingCampaign(null);
    loadCampaigns();
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this campaign?")) return;
    await db.from("outreach_campaigns").delete().eq("id", id);
    loadCampaigns();
  };

  const filtered = channelFilter === "all" ? campaigns : campaigns.filter((c) => c.channel === channelFilter);

  const totals = filtered.reduce(
    (acc, c) => ({
      spend: acc.spend + (c.spend_cents ?? 0),
      leads: acc.leads + (c.lead_count ?? 0),
    }),
    { spend: 0, leads: 0 }
  );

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
          <h1 className="font-heading text-2xl font-bold text-foreground-950">Ads &amp; Cold Email Outreach</h1>
          <p className="mt-1 text-sm text-foreground-600">
            {filtered.length} campaigns · {money(totals.spend)} spent · {totals.leads} leads generated · {SITE_LABELS[site]}
          </p>
        </div>
        <button
          onClick={handleNew}
          className="rounded-lg bg-primary-500 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-primary-600 whitespace-nowrap"
        >
          + Add Campaign
        </button>
      </div>

      <div className="mb-6 flex gap-1 rounded-xl border border-brand-border bg-brand-surface p-1 w-fit">
        {["all", "paid_ads", "cold_email"].map((c) => (
          <button
            key={c}
            onClick={() => setChannelFilter(c)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              channelFilter === c ? "bg-primary-500 text-white" : "text-foreground-600 hover:text-foreground-950"
            }`}
          >
            {c === "all" ? "All" : c === "paid_ads" ? "Paid Ads" : "Cold Email"}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-brand-border bg-brand-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-brand-border bg-background-50">
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Campaign</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Channel</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Status</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Spend / Budget</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Sent/Clicks</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Replies/Fills</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Leads</th>
                <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id} className="border-b border-brand-border/50 last:border-0 hover:bg-background-50">
                  <td className="px-5 py-3">
                    <p className="text-sm font-bold text-foreground-950">{c.name}</p>
                    <p className="text-xs text-foreground-500">{c.platform || "—"}</p>
                  </td>
                  <td className="px-5 py-3 text-sm text-foreground-700">
                    {c.channel === "cold_email" ? "Cold Email" : "Paid Ads"}
                  </td>
                  <td className="px-5 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${STATUS_COLORS[c.status] || "bg-gray-100 text-gray-600"}`}>
                      {c.status}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-sm text-foreground-700">
                    {money(c.spend_cents)} / {money(c.budget_cents)}
                  </td>
                  <td className="px-5 py-3 text-sm text-foreground-700">{c.sent_count ?? 0}</td>
                  <td className="px-5 py-3 text-sm text-foreground-700">{c.reply_count ?? 0}</td>
                  <td className="px-5 py-3 text-sm font-bold text-primary-600">{c.lead_count ?? 0}</td>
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
                  <td colSpan={8} className="px-5 py-10 text-center text-sm text-foreground-500">
                    No campaigns yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showForm && (
        <CampaignFormModal campaign={editingCampaign} site={site} onClose={handleFormClose} onSave={handleFormSave} />
      )}
    </div>
  );
}
