import { useState, useEffect } from "react";
import { db } from "@/lib/db";
import { jobs } from "@/mocks/jobs";

interface ProfileRow {
  id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  has_cdl: boolean;
  cdl_state: string | null;
  experience: string | null;
  driver_type: string | null;
  preferred_route: string | null;
  preferred_equipment: string | null;
  home_time_preference: string | null;
  min_pay_expectation: string | null;
  created_at: string;
}

interface ApplicationRow {
  id: number;
  user_id: string | null;
  job_id: number;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
  applicant_name: string | null;
  applicant_email: string | null;
  applicant_phone: string | null;
  has_cdl: boolean | null;
  cdl_class: string | null;
  cdl_state: string | null;
  endorsements: string[] | null;
  experience: string | null;
  preferred_route: string | null;
  preferred_equipment: string | null;
  home_time_preference: string | null;
  min_pay_expectation: string | null;
}

const statusStyles: Record<string, string> = {
  submitted: "bg-blue-50 text-blue-600 border-blue-200",
  reviewed: "bg-yellow-50 text-yellow-600 border-yellow-200",
  contacted: "bg-primary-50 text-primary-500 border-primary-200",
  hired: "bg-green-50 text-green-600 border-green-200",
  rejected: "bg-red-50 text-red-600 border-red-200",
};

const statusLabels: Record<string, string> = {
  submitted: "Submitted",
  reviewed: "Under Review",
  contacted: "Contacted",
  hired: "Hired",
  rejected: "Not Selected",
};

export default function AdminDrivers() {
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [applications, setApplications] = useState<ApplicationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"overview" | "drivers" | "applications">("overview");
  const [driverSearch, setDriverSearch] = useState("");
  const [appFilter, setAppFilter] = useState("all");
  const [selectedProfile, setSelectedProfile] = useState<ProfileRow | null>(null);
  const [editingProfile, setEditingProfile] = useState<ProfileRow | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [selectedApplication, setSelectedApplication] = useState<ApplicationRow | null>(null);
  const [editingApplication, setEditingApplication] = useState<ApplicationRow | null>(null);
  const [savingApplication, setSavingApplication] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    const [profilesRes, appsRes] = await Promise.all([
      db.from("profiles").select("*").order("created_at", { ascending: false }),
      db.from("applications").select("*").order("created_at", { ascending: false }),
    ]);
    setProfiles(profilesRes.data ?? []);
    setApplications(appsRes.data ?? []);
    setLoading(false);
  };

  const updateApplicationStatus = async (id: number, status: string, notes?: string) => {
    const update: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (notes !== undefined) update.notes = notes;
    await db.from("applications").update(update).eq("id", id);
    setApplications((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status, notes: notes ?? a.notes, updated_at: new Date().toISOString() } : a))
    );
  };

  const getJobById = (jobId: number) => jobs.find((j) => Number(j.id) === jobId);

  const saveProfile = async (updates: Partial<ProfileRow>) => {
    if (!editingProfile) return;
    setSavingProfile(true);
    await db.from("profiles").update(updates).eq("id", editingProfile.id);
    const updated = { ...editingProfile, ...updates };
    setProfiles((prev) => prev.map((p) => (p.id === editingProfile.id ? updated : p)));
    setSavingProfile(false);
    setEditingProfile(null);
    setSelectedProfile(null);
  };

  const deleteProfile = async (id: string) => {
    if (!confirm("Delete this driver profile? This cannot be undone.")) return;
    await db.from("profiles").delete().eq("id", id);
    setProfiles((prev) => prev.filter((p) => p.id !== id));
    setSelectedProfile(null);
    setEditingProfile(null);
  };

  const saveApplication = async (updates: Partial<ApplicationRow>) => {
    if (!editingApplication) return;
    setSavingApplication(true);
    await db.from("applications").update({ ...updates, updated_at: new Date().toISOString() }).eq("id", editingApplication.id);
    const updated = { ...editingApplication, ...updates, updated_at: new Date().toISOString() };
    setApplications((prev) => prev.map((a) => (a.id === editingApplication.id ? updated : a)));
    setSavingApplication(false);
    setEditingApplication(null);
    setSelectedApplication(null);
  };

  const deleteApplication = async (id: number) => {
    if (!confirm("Delete this application? This cannot be undone.")) return;
    await db.from("applications").delete().eq("id", id);
    setApplications((prev) => prev.filter((a) => a.id !== id));
    setSelectedApplication(null);
    setEditingApplication(null);
  };

  const filteredDrivers = profiles.filter((p) => {
    const term = driverSearch.toLowerCase();
    return (
      (p.full_name?.toLowerCase() || "").includes(term) ||
      (p.phone?.toLowerCase() || "").includes(term) ||
      (p.driver_type?.toLowerCase() || "").includes(term) ||
      (p.preferred_route?.toLowerCase() || "").includes(term)
    );
  });

  const filteredApplications = appFilter === "all"
    ? applications
    : applications.filter((a) => a.status === appFilter);

  const stats = {
    totalDrivers: profiles.length,
    newDriversToday: profiles.filter((p) => {
      const d = new Date(p.created_at);
      const today = new Date();
      return d.toDateString() === today.toDateString();
    }).length,
    totalApplications: applications.length,
    pendingApplications: applications.filter((a) => a.status === "submitted" || a.status === "reviewed").length,
    hiredThisMonth: applications.filter((a) => {
      if (a.status !== "hired") return false;
      const d = new Date(a.updated_at);
      const now = new Date();
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length,
  };

  const driverTypeCounts = () => {
    const counts: Record<string, number> = {};
    profiles.forEach((p) => {
      const type = p.driver_type || "unknown";
      counts[type] = (counts[type] || 0) + 1;
    });
    return counts;
  };

  const expCounts = () => {
    const counts: Record<string, number> = {};
    profiles.forEach((p) => {
      const exp = p.experience || "unknown";
      counts[exp] = (counts[exp] || 0) + 1;
    });
    return counts;
  };

  return (
    <div className="p-6 md:p-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="font-heading text-2xl font-bold text-foreground-950">Driver & Application CRM</h1>
        <p className="mt-1 text-sm text-foreground-600">Manage driver profiles, applications, and placement tracking.</p>
      </div>

      {/* Stats Cards */}
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: "Total Drivers", value: stats.totalDrivers, icon: "ri-user-line", color: "text-primary-500" },
          { label: "New Today", value: stats.newDriversToday, icon: "ri-user-add-line", color: "text-green-600" },
          { label: "Total Apps", value: stats.totalApplications, icon: "ri-send-plane-line", color: "text-blue-600" },
          { label: "Pending Review", value: stats.pendingApplications, icon: "ri-time-line", color: "text-yellow-600" },
          { label: "Hired (Month)", value: stats.hiredThisMonth, icon: "ri-briefcase-line", color: "text-green-600" },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-brand-border bg-brand-surface p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-50">
                <i className={`${stat.icon} ${stat.color}`} />
              </div>
              <div>
                <p className="text-2xl font-bold text-foreground-950">{stat.value}</p>
                <p className="text-xs text-foreground-500">{stat.label}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="mb-6 flex gap-1 rounded-xl border border-brand-border bg-brand-surface p-1 w-fit">
        {[
          { id: "overview", label: "Overview", icon: "ri-dashboard-line" },
          { id: "drivers", label: `Drivers (${profiles.length})`, icon: "ri-user-line" },
          { id: "applications", label: `Applications (${applications.length})`, icon: "ri-send-plane-line" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === tab.id
                ? "bg-primary-500 text-white"
                : "text-foreground-600 hover:text-foreground-950"
            }`}
          >
            <i className={tab.icon} />
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
        </div>
      ) : (
        <>
          {/* OVERVIEW TAB */}
          {activeTab === "overview" && (
            <div className="grid gap-6 lg:grid-cols-3">
              {/* Driver Type Breakdown */}
              <div className="rounded-xl border border-brand-border bg-brand-surface p-6">
                <h3 className="font-heading text-lg font-bold text-foreground-950 mb-4">Driver Types</h3>
                <div className="space-y-3">
                  {Object.entries(driverTypeCounts()).map(([type, count]) => (
                    <div key={type} className="flex items-center justify-between">
                      <span className="text-sm text-foreground-900 capitalize">{type.replace("_", " ")}</span>
                      <div className="flex items-center gap-3">
                        <div className="h-2 w-24 rounded-full bg-background-200">
                          <div
                            className="h-2 rounded-full bg-primary-500"
                            style={{ width: `${profiles.length > 0 ? (count / profiles.length) * 100 : 0}%` }}
                          />
                        </div>
                        <span className="text-sm font-bold text-foreground-950 w-6 text-right">{count}</span>
                      </div>
                    </div>
                  ))}
                  {profiles.length === 0 && (
                    <p className="text-sm text-foreground-500">No driver data yet.</p>
                  )}
                </div>
              </div>

              {/* Experience Breakdown */}
              <div className="rounded-xl border border-brand-border bg-brand-surface p-6">
                <h3 className="font-heading text-lg font-bold text-foreground-950 mb-4">Experience Levels</h3>
                <div className="space-y-3">
                  {Object.entries(expCounts()).map(([exp, count]) => (
                    <div key={exp} className="flex items-center justify-between">
                      <span className="text-sm text-foreground-900">{exp}</span>
                      <div className="flex items-center gap-3">
                        <div className="h-2 w-24 rounded-full bg-background-200">
                          <div
                            className="h-2 rounded-full bg-primary-500"
                            style={{ width: `${profiles.length > 0 ? (count / profiles.length) * 100 : 0}%` }}
                          />
                        </div>
                        <span className="text-sm font-bold text-foreground-950 w-6 text-right">{count}</span>
                      </div>
                    </div>
                  ))}
                  {profiles.length === 0 && (
                    <p className="text-sm text-foreground-500">No driver data yet.</p>
                  )}
                </div>
              </div>

              {/* Recent Applications */}
              <div className="rounded-xl border border-brand-border bg-brand-surface p-6">
                <h3 className="font-heading text-lg font-bold text-foreground-950 mb-4">Recent Applications</h3>
                <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                  {applications.slice(0, 8).map((app) => {
                    const job = getJobById(app.job_id);
                    const driver = profiles.find((p) => p.id === app.user_id);
                    const applicantName = app.applicant_name || driver?.full_name || "Unknown applicant";
                    return (
                      <div key={app.id} className="rounded-lg border border-brand-border bg-background-50 p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-foreground-950">{job?.title || `Job #${app.job_id}`}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusStyles[app.status] || ""}`}>
                            {statusLabels[app.status] || app.status}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-foreground-500">
                          {applicantName} &middot; {new Date(app.created_at).toLocaleDateString()}
                        </p>
                      </div>
                    );
                  })}
                  {applications.length === 0 && (
                    <p className="text-sm text-foreground-500">No applications yet.</p>
                  )}
                </div>
              </div>

              {/* Recent Drivers Table */}
              <div className="rounded-xl border border-brand-border bg-brand-surface p-6 lg:col-span-3">
                <h3 className="font-heading text-lg font-bold text-foreground-950 mb-4">Latest Driver Signups</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-brand-border">
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Name</th>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Type</th>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Experience</th>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Route</th>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Equipment</th>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Joined</th>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {profiles.slice(0, 6).map((p) => (
                        <tr key={p.id} className="border-b border-brand-border/50 last:border-0">
                          <td className="py-3 text-sm font-semibold text-foreground-950">{p.full_name || "N/A"}</td>
                          <td className="py-3 text-sm text-foreground-600 capitalize">{p.driver_type?.replace("_", " ") || "N/A"}</td>
                          <td className="py-3 text-sm text-foreground-600">{p.experience || "N/A"}</td>
                          <td className="py-3 text-sm text-foreground-600">{p.preferred_route || "N/A"}</td>
                          <td className="py-3 text-sm text-foreground-600">{p.preferred_equipment || "N/A"}</td>
                          <td className="py-3 text-sm text-foreground-600">{new Date(p.created_at).toLocaleDateString()}</td>
                          <td className="py-3">
                            <button
                              onClick={() => setSelectedProfile(p)}
                              className="rounded-md border border-brand-border px-2 py-1 text-xs font-semibold text-foreground-600 transition-colors hover:border-primary-400 hover:text-primary-500"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))}
                      {profiles.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-sm text-foreground-500">
                            No drivers signed up yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* DRIVERS TAB */}
          {activeTab === "drivers" && (
            <div className="rounded-xl border border-brand-border bg-brand-surface p-6">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="font-heading text-lg font-bold text-foreground-950">All Drivers</h3>
                <input
                  type="text"
                  value={driverSearch}
                  onChange={(e) => setDriverSearch(e.target.value)}
                  placeholder="Search by name, phone, type, route..."
                  className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 placeholder-foreground-400 outline-none focus:border-primary-400 sm:w-80"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-brand-border">
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Name</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Phone</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">CDL</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Type</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Experience</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Route</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Equipment</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Home Time</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Min Pay</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Joined</th>
                      <th className="pb-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDrivers.map((p) => (
                      <tr key={p.id} className="border-b border-brand-border/50 last:border-0">
                        <td className="py-3 text-sm font-semibold text-foreground-950">{p.full_name || "N/A"}</td>
                        <td className="py-3 text-sm text-foreground-600">{p.phone || "N/A"}</td>
                        <td className="py-3 text-sm text-foreground-600">
                          {p.has_cdl ? `Yes (${p.cdl_state || "N/A"})` : "No"}
                        </td>
                        <td className="py-3 text-sm text-foreground-600 capitalize">{p.driver_type?.replace("_", " ") || "N/A"}</td>
                        <td className="py-3 text-sm text-foreground-600">{p.experience || "N/A"}</td>
                        <td className="py-3 text-sm text-foreground-600">{p.preferred_route || "N/A"}</td>
                        <td className="py-3 text-sm text-foreground-600">{p.preferred_equipment || "N/A"}</td>
                        <td className="py-3 text-sm text-foreground-600">{p.home_time_preference || "N/A"}</td>
                        <td className="py-3 text-sm text-foreground-600">{p.min_pay_expectation || "N/A"}</td>
                        <td className="py-3 text-sm text-foreground-600">{new Date(p.created_at).toLocaleDateString()}</td>
                        <td className="py-3">
                          <button
                            onClick={() => setSelectedProfile(p)}
                            className="rounded-md border border-brand-border px-2 py-1 text-xs font-semibold text-foreground-600 transition-colors hover:border-primary-400 hover:text-primary-500"
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredDrivers.length === 0 && (
                      <tr>
                        <td colSpan={11} className="py-6 text-center text-sm text-foreground-500">
                          No drivers match your search.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* APPLICATIONS TAB */}
          {activeTab === "applications" && (
            <div className="rounded-xl border border-brand-border bg-brand-surface p-6">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="font-heading text-lg font-bold text-foreground-950">All Applications</h3>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-foreground-500">Filter:</label>
                  <select
                    value={appFilter}
                    onChange={(e) => setAppFilter(e.target.value)}
                    className="rounded-lg border border-brand-border bg-background-50 px-3 py-1.5 text-sm text-foreground-950 outline-none focus:border-primary-400"
                  >
                    <option value="all">All Statuses</option>
                    <option value="submitted">Submitted</option>
                    <option value="reviewed">Under Review</option>
                    <option value="contacted">Contacted</option>
                    <option value="hired">Hired</option>
                    <option value="rejected">Not Selected</option>
                  </select>
                </div>
              </div>
              <div className="space-y-3">
                {filteredApplications.map((app) => {
                  const job = getJobById(app.job_id);
                  const driver = profiles.find((p) => p.id === app.user_id);
                  const applicantName = app.applicant_name || driver?.full_name || "Unknown";
                  const applicantPhone = app.applicant_phone || driver?.phone || "No phone";
                  const applicantEmail = app.applicant_email;
                  const applicantCdl = app.has_cdl !== null ? app.has_cdl : driver?.has_cdl;
                  const applicantCdlClass = app.cdl_class || driver?.cdl_state;
                  const applicantExperience = app.experience || driver?.experience;
                  const applicantEndorsements = app.endorsements && app.endorsements.length > 0 ? app.endorsements : null;
                  const applicantRoute = app.preferred_route || driver?.preferred_route;
                  const applicantEquipment = app.preferred_equipment || driver?.preferred_equipment;
                  const applicantHomeTime = app.home_time_preference || driver?.home_time_preference;
                  const applicantMinPay = app.min_pay_expectation || driver?.min_pay_expectation;
                  const infoChips = [
                    applicantCdl == null ? "CDL: Unknown" : applicantCdl ? `CDL ${applicantCdlClass ? `Class ${applicantCdlClass}` : "Yes"}` : "No CDL",
                    applicantExperience,
                    ...(applicantEndorsements ?? []),
                    applicantRoute,
                    applicantEquipment,
                    applicantHomeTime,
                    applicantMinPay ? `Wants ${applicantMinPay}` : null,
                  ].filter((v): v is string => Boolean(v));
                  return (
                    <div key={app.id} className="rounded-lg border border-brand-border bg-background-50 p-4">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-50">
                            <i className="ri-truck-line text-primary-500" />
                          </div>
                          <div>
                            <p className="text-sm font-bold text-foreground-950">{job?.title || `Job #${app.job_id}`}</p>
                            <p className="text-xs text-foreground-500">
                              {applicantName} &middot;{" "}
                              <a href={`tel:${applicantPhone}`} className="font-semibold text-primary-500 hover:underline">{applicantPhone}</a>
                              {applicantEmail ? <> &middot; {applicantEmail}</> : null}
                              {" "}&middot; Applied {new Date(app.created_at).toLocaleDateString()}
                            </p>
                            {infoChips.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {infoChips.map((chip, i) => (
                                  <span key={i} className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${chip.startsWith("No CDL") ? "border-red-200 bg-red-50 text-red-600" : "border-brand-border bg-background-100 text-foreground-600"}`}>
                                    {chip}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wide ${statusStyles[app.status] || ""}`}>
                            {statusLabels[app.status] || app.status}
                          </span>
                          <button
                            onClick={() => setSelectedApplication(app)}
                            className="rounded-md border border-brand-border px-2 py-1 text-xs font-semibold text-foreground-600 transition-colors hover:border-primary-400 hover:text-primary-500"
                          >
                            View
                          </button>
                          <button
                            onClick={() => deleteApplication(app.id)}
                            className="rounded-md border border-brand-border px-2 py-1 text-xs font-semibold text-red-500 transition-colors hover:border-red-400"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-brand-border pt-3">
                        <span className="text-xs font-semibold text-foreground-500 self-center">Update:</span>
                        {["submitted", "reviewed", "contacted", "hired", "rejected"].map((s) => (
                          <button
                            key={s}
                            onClick={() => updateApplicationStatus(app.id, s)}
                            disabled={app.status === s}
                            className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                              app.status === s
                                ? "bg-primary-500 text-white cursor-default"
                                : "border border-brand-border text-foreground-600 hover:border-primary-400 hover:text-primary-500"
                            }`}
                          >
                            {statusLabels[s]}
                          </button>
                        ))}
                        <button
                          onClick={() => {
                            const note = prompt("Add a note:", app.notes || "");
                            if (note !== null) {
                              updateApplicationStatus(app.id, app.status, note);
                            }
                          }}
                          className="rounded-md border border-brand-border px-3 py-1 text-xs font-semibold text-foreground-600 transition-colors hover:border-primary-400 hover:text-primary-500"
                        >
                          Add Note
                        </button>
                      </div>
                      {app.notes && (
                        <div className="mt-2 rounded-md bg-primary-50 p-2">
                          <p className="text-xs text-primary-600"><span className="font-semibold">Note:</span> {app.notes}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
                {filteredApplications.length === 0 && (
                  <div className="rounded-lg bg-background-50 p-10 text-center">
                    <p className="text-sm text-foreground-500">No applications match this filter.</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Profile Detail Modal */}
      {selectedProfile && !editingProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-brand-border bg-brand-surface p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-heading text-xl font-bold text-foreground-950">Driver Profile</h3>
              <button
                onClick={() => setSelectedProfile(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-brand-border text-foreground-500 transition-colors hover:border-primary-400 hover:text-primary-500"
              >
                <i className="ri-close-line" />
              </button>
            </div>
            <div className="space-y-3">
              {[
                { label: "Name", value: selectedProfile.full_name || "N/A" },
                { label: "Phone", value: selectedProfile.phone || "N/A" },
                { label: "CDL", value: selectedProfile.has_cdl ? `Class A (${selectedProfile.cdl_state || "N/A"})` : "No CDL" },
                { label: "Experience", value: selectedProfile.experience || "N/A" },
                { label: "Driver Type", value: selectedProfile.driver_type?.replace("_", " ") || "N/A" },
                { label: "Preferred Route", value: selectedProfile.preferred_route || "N/A" },
                { label: "Equipment", value: selectedProfile.preferred_equipment || "N/A" },
                { label: "Home Time", value: selectedProfile.home_time_preference || "N/A" },
                { label: "Min Pay Goal", value: selectedProfile.min_pay_expectation || "N/A" },
                { label: "Joined", value: new Date(selectedProfile.created_at).toLocaleString() },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between border-b border-brand-border/50 pb-2">
                  <span className="text-xs font-semibold text-foreground-500 uppercase">{item.label}</span>
                  <span className="text-sm font-medium text-foreground-950">{item.value}</span>
                </div>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => deleteProfile(selectedProfile.id)}
                className="rounded-lg border border-red-200 px-4 py-2 text-sm font-bold text-red-500 transition-colors hover:bg-red-50"
              >
                Delete
              </button>
              <button
                onClick={() => setEditingProfile(selectedProfile)}
                className="flex-1 rounded-lg border border-brand-border px-4 py-2 text-sm font-bold text-foreground-700 transition-colors hover:border-primary-400 hover:text-primary-500"
              >
                Edit
              </button>
              <button
                onClick={() => setSelectedProfile(null)}
                className="flex-1 rounded-lg bg-primary-500 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Edit Modal */}
      {editingProfile && (
        <ProfileEditModal
          profile={editingProfile}
          saving={savingProfile}
          onCancel={() => setEditingProfile(null)}
          onSave={saveProfile}
        />
      )}

      {/* Application Detail Modal */}
      {selectedApplication && !editingApplication && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-brand-border bg-brand-surface p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-heading text-xl font-bold text-foreground-950">Application</h3>
              <button
                onClick={() => setSelectedApplication(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-brand-border text-foreground-500 transition-colors hover:border-primary-400 hover:text-primary-500"
              >
                <i className="ri-close-line" />
              </button>
            </div>
            <div className="space-y-3">
              {[
                { label: "Job", value: getJobById(selectedApplication.job_id)?.title || `Job #${selectedApplication.job_id}` },
                { label: "Name", value: selectedApplication.applicant_name || "N/A" },
                { label: "Phone", value: selectedApplication.applicant_phone || "N/A" },
                { label: "Email", value: selectedApplication.applicant_email || "N/A" },
                { label: "CDL", value: selectedApplication.has_cdl == null ? "Unknown (not asked)" : selectedApplication.has_cdl ? `Class ${selectedApplication.cdl_class || "N/A"} (${selectedApplication.cdl_state || "N/A"})` : "No CDL" },
                { label: "Experience", value: selectedApplication.experience || "N/A" },
                { label: "Endorsements", value: selectedApplication.endorsements?.join(", ") || "N/A" },
                { label: "Preferred Route", value: selectedApplication.preferred_route || "N/A" },
                { label: "Equipment", value: selectedApplication.preferred_equipment || "N/A" },
                { label: "Home Time", value: selectedApplication.home_time_preference || "N/A" },
                { label: "Min Pay Goal", value: selectedApplication.min_pay_expectation || "N/A" },
                { label: "Status", value: statusLabels[selectedApplication.status] || selectedApplication.status },
                { label: "Notes", value: selectedApplication.notes || "N/A" },
                { label: "Applied", value: new Date(selectedApplication.created_at).toLocaleString() },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between gap-4 border-b border-brand-border/50 pb-2">
                  <span className="text-xs font-semibold text-foreground-500 uppercase">{item.label}</span>
                  <span className="text-right text-sm font-medium text-foreground-950">{item.value}</span>
                </div>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => deleteApplication(selectedApplication.id)}
                className="rounded-lg border border-red-200 px-4 py-2 text-sm font-bold text-red-500 transition-colors hover:bg-red-50"
              >
                Delete
              </button>
              <button
                onClick={() => setEditingApplication(selectedApplication)}
                className="flex-1 rounded-lg border border-brand-border px-4 py-2 text-sm font-bold text-foreground-700 transition-colors hover:border-primary-400 hover:text-primary-500"
              >
                Edit
              </button>
              <button
                onClick={() => setSelectedApplication(null)}
                className="flex-1 rounded-lg bg-primary-500 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary-600"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Application Edit Modal */}
      {editingApplication && (
        <ApplicationEditModal
          application={editingApplication}
          saving={savingApplication}
          onCancel={() => setEditingApplication(null)}
          onSave={saveApplication}
        />
      )}
    </div>
  );
}

function FormField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">{label}</label>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
      />
    </div>
  );
}

function ProfileEditModal({
  profile,
  saving,
  onCancel,
  onSave,
}: {
  profile: ProfileRow;
  saving: boolean;
  onCancel: () => void;
  onSave: (updates: Partial<ProfileRow>) => void;
}) {
  const [fullName, setFullName] = useState(profile.full_name || "");
  const [phone, setPhone] = useState(profile.phone || "");
  const [hasCdl, setHasCdl] = useState(profile.has_cdl);
  const [cdlState, setCdlState] = useState(profile.cdl_state || "");
  const [experience, setExperience] = useState(profile.experience || "");
  const [driverType, setDriverType] = useState(profile.driver_type || "");
  const [preferredRoute, setPreferredRoute] = useState(profile.preferred_route || "");
  const [preferredEquipment, setPreferredEquipment] = useState(profile.preferred_equipment || "");
  const [homeTime, setHomeTime] = useState(profile.home_time_preference || "");
  const [minPay, setMinPay] = useState(profile.min_pay_expectation || "");

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-16">
      <div className="w-full max-w-xl rounded-2xl border border-brand-border bg-brand-surface">
        <div className="flex items-center justify-between border-b border-brand-border px-6 py-4">
          <h2 className="font-heading text-xl font-bold text-foreground-950">Edit Driver Profile</h2>
          <button
            onClick={onCancel}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand-border text-foreground-500 transition-colors hover:border-primary-400 hover:text-primary-500"
          >
            <i className="ri-close-line" />
          </button>
        </div>
        <div className="space-y-4 px-6 py-5">
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Name" value={fullName} onChange={setFullName} />
            <FormField label="Phone" value={phone} onChange={setPhone} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Has CDL</label>
              <select
                value={hasCdl ? "yes" : "no"}
                onChange={(e) => setHasCdl(e.target.value === "yes")}
                className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
              >
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </div>
            <FormField label="CDL State" value={cdlState} onChange={setCdlState} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Experience" value={experience} onChange={setExperience} />
            <FormField label="Driver Type" value={driverType} onChange={setDriverType} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Preferred Route" value={preferredRoute} onChange={setPreferredRoute} />
            <FormField label="Preferred Equipment" value={preferredEquipment} onChange={setPreferredEquipment} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Home Time Preference" value={homeTime} onChange={setHomeTime} />
            <FormField label="Min Pay Expectation" value={minPay} onChange={setMinPay} />
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 border-t border-brand-border px-6 py-4">
          <button onClick={onCancel} className="rounded-lg px-4 py-2 text-sm font-semibold text-foreground-600 hover:text-foreground-950">
            Cancel
          </button>
          <button
            onClick={() =>
              onSave({
                full_name: fullName.trim() || null,
                phone: phone.trim() || null,
                has_cdl: hasCdl,
                cdl_state: cdlState.trim() || null,
                experience: experience.trim() || null,
                driver_type: driverType.trim() || null,
                preferred_route: preferredRoute.trim() || null,
                preferred_equipment: preferredEquipment.trim() || null,
                home_time_preference: homeTime.trim() || null,
                min_pay_expectation: minPay.trim() || null,
              })
            }
            disabled={saving}
            className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary-600 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ApplicationEditModal({
  application,
  saving,
  onCancel,
  onSave,
}: {
  application: ApplicationRow;
  saving: boolean;
  onCancel: () => void;
  onSave: (updates: Partial<ApplicationRow>) => void;
}) {
  const [name, setName] = useState(application.applicant_name || "");
  const [phone, setPhone] = useState(application.applicant_phone || "");
  const [email, setEmail] = useState(application.applicant_email || "");
  const [experience, setExperience] = useState(application.experience || "");
  const [preferredRoute, setPreferredRoute] = useState(application.preferred_route || "");
  const [preferredEquipment, setPreferredEquipment] = useState(application.preferred_equipment || "");
  const [homeTime, setHomeTime] = useState(application.home_time_preference || "");
  const [minPay, setMinPay] = useState(application.min_pay_expectation || "");
  const [status, setStatus] = useState(application.status);
  const [notes, setNotes] = useState(application.notes || "");

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-16">
      <div className="w-full max-w-xl rounded-2xl border border-brand-border bg-brand-surface">
        <div className="flex items-center justify-between border-b border-brand-border px-6 py-4">
          <h2 className="font-heading text-xl font-bold text-foreground-950">Edit Application</h2>
          <button
            onClick={onCancel}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand-border text-foreground-500 transition-colors hover:border-primary-400 hover:text-primary-500"
          >
            <i className="ri-close-line" />
          </button>
        </div>
        <div className="space-y-4 px-6 py-5">
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Name" value={name} onChange={setName} />
            <FormField label="Phone" value={phone} onChange={setPhone} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Email" value={email} onChange={setEmail} />
            <FormField label="Experience" value={experience} onChange={setExperience} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Preferred Route" value={preferredRoute} onChange={setPreferredRoute} />
            <FormField label="Preferred Equipment" value={preferredEquipment} onChange={setPreferredEquipment} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <FormField label="Home Time Preference" value={homeTime} onChange={setHomeTime} />
            <FormField label="Min Pay Expectation" value={minPay} onChange={setMinPay} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2 text-sm text-foreground-950 outline-none focus:border-primary-500"
            >
              {Object.keys(statusLabels).map((s) => (
                <option key={s} value={s}>{statusLabels[s]}</option>
              ))}
            </select>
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
          <button onClick={onCancel} className="rounded-lg px-4 py-2 text-sm font-semibold text-foreground-600 hover:text-foreground-950">
            Cancel
          </button>
          <button
            onClick={() =>
              onSave({
                applicant_name: name.trim() || null,
                applicant_phone: phone.trim() || null,
                applicant_email: email.trim() || null,
                experience: experience.trim() || null,
                preferred_route: preferredRoute.trim() || null,
                preferred_equipment: preferredEquipment.trim() || null,
                home_time_preference: homeTime.trim() || null,
                min_pay_expectation: minPay.trim() || null,
                status,
                notes: notes.trim() || null,
              })
            }
            disabled={saving}
            className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary-600 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}