import { useState } from "react";

const CHANNELS = ["cold_email", "paid_ads"];
const STATUSES = ["draft", "active", "paused", "completed"];

interface CampaignFormProps {
  campaign?: any;
  site: string;
  onClose: () => void;
  onSave: () => void;
}

function dollarsToCents(v: string): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export default function CampaignFormModal({ campaign, site, onClose, onSave }: CampaignFormProps) {
  const [name, setName] = useState(campaign?.name || "");
  const [channel, setChannel] = useState(campaign?.channel || "paid_ads");
  const [platform, setPlatform] = useState(campaign?.platform || "");
  const [status, setStatus] = useState(campaign?.status || "draft");
  const [budget, setBudget] = useState(campaign ? String((campaign.budget_cents ?? 0) / 100) : "");
  const [spend, setSpend] = useState(campaign ? String((campaign.spend_cents ?? 0) / 100) : "");
  const [sentCount, setSentCount] = useState(campaign?.sent_count ?? 0);
  const [replyCount, setReplyCount] = useState(campaign?.reply_count ?? 0);
  const [leadCount, setLeadCount] = useState(campaign?.lead_count ?? 0);
  const [notes, setNotes] = useState(campaign?.notes || "");
  const [saving, setSaving] = useState(false);

  const isEdit = !!campaign;
  const isColdEmail = channel === "cold_email";

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);

    const payload = {
      name: name.trim(),
      channel,
      platform: platform.trim() || null,
      status,
      budget_cents: dollarsToCents(budget),
      spend_cents: dollarsToCents(spend),
      sent_count: Number(sentCount) || 0,
      reply_count: Number(replyCount) || 0,
      lead_count: Number(leadCount) || 0,
      notes: notes.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const { db } = await import("@/lib/db");

    if (isEdit) {
      await db.from("outreach_campaigns").update(payload).eq("id", campaign.id);
    } else {
      await db.from("outreach_campaigns").insert({ ...payload, site, created_at: new Date().toISOString() });
    }

    setSaving(false);
    onSave();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-16">
      <div className="w-full max-w-xl rounded-2xl border border-brand-border bg-brand-surface">
        <div className="flex items-center justify-between border-b border-brand-border px-6 py-4">
          <h2 className="font-heading text-xl font-bold text-foreground-950">
            {isEdit ? "Edit Campaign" : "Add Campaign"}
          </h2>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand-border text-foreground-500 transition-colors hover:border-primary-400 hover:text-primary-500"
          >
            <i className="ri-close-line" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Campaign Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
            />
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Channel</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              >
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>{c === "cold_email" ? "Cold Email" : "Paid Ads"}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Platform</label>
              <input
                type="text"
                placeholder={isColdEmail ? "e.g. Instantly, SMTP" : "e.g. Google Ads, Meta Ads"}
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500 capitalize"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s} className="capitalize">{s}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Budget ($)</label>
              <input
                type="number"
                step="0.01"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Spend to date ($)</label>
              <input
                type="number"
                step="0.01"
                value={spend}
                onChange={(e) => setSpend(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">
                {isColdEmail ? "Emails Sent" : "Clicks"}
              </label>
              <input
                type="number"
                value={sentCount}
                onChange={(e) => setSentCount(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">
                {isColdEmail ? "Replies" : "Form Fills"}
              </label>
              <input
                type="number"
                value={replyCount}
                onChange={(e) => setReplyCount(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Leads/Conversions</label>
              <input
                type="number"
                value={leadCount}
                onChange={(e) => setLeadCount(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Notes</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-brand-border px-6 py-4">
          <button
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-foreground-600 hover:text-foreground-950"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !name.trim()}
            className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary-600 disabled:opacity-50"
          >
            {saving ? "Saving..." : isEdit ? "Save Changes" : "Add Campaign"}
          </button>
        </div>
      </div>
    </div>
  );
}
