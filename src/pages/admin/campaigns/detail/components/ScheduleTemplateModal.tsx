import { useState, useEffect } from "react";
import { db } from "@/lib/db";

interface ScheduleTemplateModalProps {
  template: any;
  campaignId: string;
  onClose: () => void;
  onScheduled: () => void;
}

function defaultScheduledAt(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export default function ScheduleTemplateModal({ template, campaignId, onClose, onScheduled }: ScheduleTemplateModalProps) {
  const [groups, setGroups] = useState<any[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [groupId, setGroupId] = useState<string>("");
  const [scheduledAt, setScheduledAt] = useState(defaultScheduledAt());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    db.from("recruitment_groups")
      .select("*")
      .order("name")
      .then(({ data }: any) => {
        const active = (data ?? []).filter((g: any) => g.status !== "banned");
        setGroups(active);
        if (active.length > 0) setGroupId(String(active[0].id));
        setLoadingGroups(false);
      });
  }, []);

  const handleSchedule = async () => {
    if (!groupId || !scheduledAt) return;
    setSaving(true);
    setError("");

    const { error: err } = await db.from("queued_posts").insert({
      campaign_id: parseInt(campaignId),
      group_id: parseInt(groupId),
      template_id: template.id,
      headline: template.type,
      description: template.content,
      content: template.content,
      status: "pending",
      scheduled_at: new Date(scheduledAt).toISOString(),
    });

    setSaving(false);
    if (err) {
      setError(err.message ?? "Could not schedule this post");
      return;
    }
    onScheduled();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-12">
      <div className="w-full max-w-lg rounded-2xl border border-brand-border bg-brand-surface">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-brand-border px-6 py-4">
          <h2 className="font-heading text-xl font-bold text-foreground-950">Schedule Post</h2>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand-border text-foreground-500 transition-colors hover:border-primary-400 hover:text-primary-500"
          >
            <i className="ri-close-line" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-5 px-6 py-5">
          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-foreground-500">Content</label>
            <p className="rounded-lg border border-brand-border bg-background-50 px-4 py-3 text-xs text-foreground-700 whitespace-pre-wrap line-clamp-6">
              {template.content}
            </p>
          </div>

          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-foreground-500">Recruitment Group</label>
            {loadingGroups ? (
              <p className="text-xs text-foreground-400">Loading groups…</p>
            ) : groups.length === 0 ? (
              <p className="rounded-lg bg-yellow-50 border border-yellow-200 px-3 py-2 text-xs text-yellow-700">
                No active recruitment groups. Add one in Groups first.
              </p>
            ) : (
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-primary-400"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} {g.platform ? `(${g.platform})` : ""}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-foreground-500">Scheduled For</label>
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-primary-400"
            />
          </div>

          {error && (
            <p className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-600">{error}</p>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-3 border-t border-brand-border px-6 py-4">
          <button
            onClick={onClose}
            className="rounded-lg border border-brand-border px-4 py-2.5 text-sm font-semibold text-foreground-600 transition-colors hover:border-foreground-400 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            onClick={handleSchedule}
            disabled={saving || !groupId || groups.length === 0}
            className="rounded-lg bg-primary-500 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-primary-600 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            {saving ? "Scheduling..." : "Add to Queue"}
          </button>
        </div>
      </div>
    </div>
  );
}
