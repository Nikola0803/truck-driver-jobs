import { useState, useEffect } from "react";

const TYPES = ["enquiry", "support", "press", "partner", "advertiser"];
const STATUSES = ["new", "in_progress", "resolved", "archived"];

interface VisitEvent {
  event_type: string;
  path: string | null;
  referrer_domain: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  created_at: string;
}

interface VisitHistory {
  sessionId: string | null;
  firstVisit: VisitEvent | null;
  events: VisitEvent[];
}

function VisitHistoryPanel({ contactId }: { contactId: number }) {
  const [history, setHistory] = useState<VisitHistory | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = typeof window !== "undefined" ? localStorage.getItem("tdj_token") : null;
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    fetch(`/api/admin/business/contacts/${contactId}/visits`, { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setHistory(d))
      .catch(() => setHistory(null))
      .finally(() => setLoading(false));
  }, [contactId]);

  if (loading) {
    return <div className="h-16 animate-pulse rounded-lg bg-background-50" />;
  }

  if (!history?.sessionId) {
    return (
      <p className="rounded-lg bg-background-50 px-3 py-2 text-xs text-foreground-500">
        No browsing history linked to this enquiry — it was either added manually or submitted before this tracking existed.
      </p>
    );
  }

  const fv = history.firstVisit;

  return (
    <div className="space-y-3">
      {fv && (
        <div className="rounded-lg bg-background-50 px-3 py-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-foreground-500">First visit came from</p>
          <p className="mt-0.5 text-xs text-foreground-800">
            {fv.utm_source
              ? `${fv.utm_source}${fv.utm_medium ? ` / ${fv.utm_medium}` : ""}${fv.utm_campaign ? ` — campaign "${fv.utm_campaign}"` : ""}`
              : fv.referrer_domain
                ? `Referral from ${fv.referrer_domain}`
                : "Direct (no referrer or campaign)"}
          </p>
        </div>
      )}
      <div className="max-h-48 overflow-y-auto rounded-lg border border-brand-border">
        {history.events.map((e, i) => (
          <div key={i} className="flex items-center justify-between border-b border-brand-border/50 px-3 py-1.5 text-xs last:border-0">
            <span className="font-mono text-foreground-700">{e.path || e.event_type}</span>
            <span className="text-foreground-400">{new Date(e.created_at).toLocaleString()}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface ContactFormProps {
  contact?: any;
  site: string;
  onClose: () => void;
  onSave: () => void;
}

export default function ContactFormModal({ contact, site, onClose, onSave }: ContactFormProps) {
  const [name, setName] = useState(contact?.name || "");
  const [email, setEmail] = useState(contact?.email || "");
  const [phone, setPhone] = useState(contact?.phone || "");
  const [company, setCompany] = useState(contact?.company || "");
  const [type, setType] = useState(contact?.type || "enquiry");
  const [channel, setChannel] = useState(contact?.channel || "");
  const [status, setStatus] = useState(contact?.status || "new");
  const [message, setMessage] = useState(contact?.message || "");
  const [notes, setNotes] = useState(contact?.notes || "");
  const [saving, setSaving] = useState(false);

  const isEdit = !!contact;

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);

    const payload = {
      name: name.trim(),
      email: email.trim() || null,
      phone: phone.trim() || null,
      company: company.trim() || null,
      type,
      channel: channel.trim() || null,
      status,
      message: message.trim() || null,
      notes: notes.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const { db } = await import("@/lib/db");

    if (isEdit) {
      await db.from("business_contacts").update(payload).eq("id", contact.id);
    } else {
      await db.from("business_contacts").insert({ ...payload, site, created_at: new Date().toISOString() });
    }

    setSaving(false);
    onSave();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-16">
      <div className="w-full max-w-xl rounded-2xl border border-brand-border bg-brand-surface">
        <div className="flex items-center justify-between border-b border-brand-border px-6 py-4">
          <h2 className="font-heading text-xl font-bold text-foreground-950">
            {isEdit ? "Edit Contact" : "Add Contact"}
          </h2>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand-border text-foreground-500 transition-colors hover:border-primary-400 hover:text-primary-500"
          >
            <i className="ri-close-line" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Company</label>
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500 capitalize"
              >
                {TYPES.map((t) => (
                  <option key={t} value={t} className="capitalize">{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>{s.replace("_", " ")}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Channel</label>
              <input
                type="text"
                placeholder="e.g. site form, referral"
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Message</label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Internal Notes</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
            />
          </div>

          {isEdit && (
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Visit History</label>
              <VisitHistoryPanel contactId={contact.id} />
            </div>
          )}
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
            {saving ? "Saving..." : isEdit ? "Save Changes" : "Add Contact"}
          </button>
        </div>
      </div>
    </div>
  );
}
