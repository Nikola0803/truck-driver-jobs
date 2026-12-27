import { useState, useEffect, useCallback } from "react";
import { db } from "@/lib/db";

interface ServiceRequest {
  id: number;
  name: string;
  email: string | null;
  phone: string;
  category: string;
  description: string | null;
  city: string | null;
  state: string | null;
  status: "pending" | "approved" | "unlocked" | "rejected";
  admin_notes: string | null;
  created_at: string;
}

const statusStyles: Record<string, string> = {
  pending: "bg-yellow-50 text-yellow-600 border-yellow-200",
  approved: "bg-primary-50 text-primary-500 border-primary-200",
  unlocked: "bg-green-50 text-green-600 border-green-200",
  rejected: "bg-red-50 text-red-500 border-red-200",
};

export default function ServiceRequestsPanel() {
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>("pending");
  const [search, setSearch] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    db.from("service_requests").select("*").order("created_at", { ascending: false }).then(({ data }) => {
      setRequests((data ?? []) as ServiceRequest[]);
      setLoading(false);
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  const setStatus = async (id: number, status: ServiceRequest["status"]) => {
    await db.from("service_requests").update({ status }).eq("id", id);
    load();
  };

  const byStatus = filter === "all" ? requests : requests.filter((r) => r.status === filter);
  const q = search.trim().toLowerCase();
  const filtered = q
    ? byStatus.filter((r) =>
        r.name.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        (r.email ?? "").toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        (r.description ?? "").toLowerCase().includes(q) ||
        (r.city ?? "").toLowerCase().includes(q) ||
        (r.state ?? "").toLowerCase().includes(q)
      )
    : byStatus;
  const counts = {
    pending: requests.filter((r) => r.status === "pending").length,
    approved: requests.filter((r) => r.status === "approved").length,
    unlocked: requests.filter((r) => r.status === "unlocked").length,
    rejected: requests.filter((r) => r.status === "rejected").length,
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
      </div>
    );
  }

  return (
    <div>
      <p className="mb-4 text-sm text-foreground-600">
        Leads from visitors asking for a service (ELD Support, insurance, etc). <strong>Pending</strong> needs a scam check.
        <strong> Approve</strong> keeps it as your own exclusive lead to work first — it stays off the public directory.
        Only <strong>Unlock</strong> releases it (anonymized, no contact info) on /directory for other providers to see.
      </p>

      <div className="mb-4">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, phone, email, category, or location..."
          className="w-full rounded-lg border border-brand-border bg-brand-surface px-4 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400 sm:w-96"
        />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {(["pending", "approved", "unlocked", "rejected", "all"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`rounded-full px-3 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors ${
              filter === s ? "bg-accent-500 text-white" : "border border-brand-border bg-brand-surface text-foreground-600 hover:text-foreground-950"
            }`}
          >
            {s}{s !== "all" ? ` (${counts[s as keyof typeof counts]})` : ""}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((r) => (
          <div key={r.id} className="rounded-lg border border-brand-border bg-background-50 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="text-sm font-bold text-foreground-950">{r.category}</p>
                <p className="text-xs text-foreground-500">
                  {r.name} &middot;{" "}
                  <a href={`tel:${r.phone}`} className="font-semibold text-primary-500 hover:underline">{r.phone}</a>
                  {r.email ? <> &middot; {r.email}</> : null}
                  {(r.city || r.state) ? <> &middot; {[r.city, r.state].filter(Boolean).join(", ")}</> : null}
                  {" "}&middot; {new Date(r.created_at).toLocaleDateString()}
                </p>
                {r.description && <p className="mt-1.5 text-xs text-foreground-600">{r.description}</p>}
              </div>
              <span className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wide ${statusStyles[r.status] || ""}`}>
                {r.status}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 border-t border-brand-border pt-3">
              {r.status === "pending" && (
                <>
                  <button onClick={() => setStatus(r.id, "approved")} className="rounded-md bg-primary-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-primary-600">
                    Approve (keep for us)
                  </button>
                  <button onClick={() => setStatus(r.id, "rejected")} className="rounded-md border border-brand-border px-3 py-1.5 text-xs font-semibold text-foreground-600 hover:border-red-300 hover:text-red-500">
                    Reject (scam/spam)
                  </button>
                </>
              )}
              {r.status === "approved" && (
                <>
                  <span className="self-center text-xs text-foreground-500">Working this lead ourselves.</span>
                  <button onClick={() => setStatus(r.id, "unlocked")} className="rounded-md border border-brand-border px-3 py-1.5 text-xs font-semibold text-foreground-600 hover:border-accent-400 hover:text-accent-600">
                    Unlock for others
                  </button>
                </>
              )}
              {r.status === "unlocked" && (
                <span className="self-center text-xs text-foreground-500">Live on /directory (anonymized).</span>
              )}
              {r.status === "rejected" && (
                <button onClick={() => setStatus(r.id, "pending")} className="rounded-md border border-brand-border px-3 py-1.5 text-xs font-semibold text-foreground-600 hover:text-foreground-950">
                  Reopen
                </button>
              )}
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="rounded-lg border border-brand-border bg-background-50 p-8 text-center text-sm text-foreground-500">
            No {filter !== "all" ? filter : ""} requests.
          </div>
        )}
      </div>
    </div>
  );
}
