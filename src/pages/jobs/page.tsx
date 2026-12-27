import { useState, useMemo, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import Navbar from "@/components/feature/Navbar";
import Footer from "@/components/feature/Footer";
import SeoHead from "@/components/feature/SeoHead";
import JobCard from "@/components/feature/JobCard";
import ApplyModal from "@/components/feature/ApplyModal";
import JobFilters, { type JobFilterState, DEFAULT_FILTERS } from "@/pages/home/components/JobFilters";
import { useAuth } from "@/hooks/useAuth";
import { db } from "@/lib/db";
import SITE_URL from "@/lib/siteUrl";
import { dbJobToJob } from "@/lib/jobMapper";
import type { Job } from "@/mocks/jobs";

export default function JobsList() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [sortBy, setSortBy] = useState("relevance");
  const [applyJobId, setApplyJobId] = useState("");
  const [applyOpen, setApplyOpen] = useState(false);
  const [allJobs, setAllJobs] = useState<Job[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [savedJobIds, setSavedJobIds] = useState<Set<number>>(new Set());
  const [appliedJobIds, setAppliedJobIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [visibleCount, setVisibleCount] = useState(24);

  const jobType = (searchParams.get("type") ?? "driving") as "driving" | "office";

  const setJobType = useCallback((t: "driving" | "office") => {
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set("type", t);
      // clear type-specific filters when switching
      p.delete("category");
      p.delete("cdl_class");
      return p;
    }, { replace: true });
    setVisibleCount(24);
  }, [setSearchParams]);

  // Filters synced to URL params
  const filters: JobFilterState = useMemo(() => ({
    q: searchParams.get("q") ?? "",
    category: searchParams.get("category") ?? "",
    cdl_class: searchParams.get("cdl_class") ?? "",
    location_type: searchParams.get("location_type") ?? "",
    job_type: searchParams.get("job_type") ?? "",
    max_pay: parseInt(searchParams.get("max_pay") ?? "0") || 0,
    pay_period: searchParams.get("pay_period") ?? "monthly",
    posted_within: searchParams.get("posted_within") ?? "",
    employer: searchParams.get("employer") ?? "",
    experience: searchParams.get("experience") ?? "",
    routeType: searchParams.getAll("routeType"),
    equipment: searchParams.getAll("equipment"),
    homeTime: searchParams.getAll("homeTime"),
  }), [searchParams]);

  const setFilters = useCallback((f: JobFilterState) => {
    const p = new URLSearchParams();
    p.set("type", jobType);
    if (f.q) p.set("q", f.q);
    if (f.category) p.set("category", f.category);
    if (f.cdl_class) p.set("cdl_class", f.cdl_class);
    if (f.location_type) p.set("location_type", f.location_type);
    if (f.job_type) p.set("job_type", f.job_type);
    if (f.max_pay > 0) p.set("max_pay", String(f.max_pay));
    if (f.pay_period && f.pay_period !== "monthly") p.set("pay_period", f.pay_period);
    if (f.posted_within) p.set("posted_within", f.posted_within);
    if (f.employer) p.set("employer", f.employer);
    if (f.experience) p.set("experience", f.experience);
    f.routeType.forEach((v) => p.append("routeType", v));
    f.equipment.forEach((v) => p.append("equipment", v));
    f.homeTime.forEach((v) => p.append("homeTime", v));
    setSearchParams(p, { replace: true });
    setVisibleCount(24);
  }, [setSearchParams, jobType]);

  useEffect(() => {
    db.from("jobs")
      .select("*")
      .eq("status", "active")
      .order("featured", { ascending: false })
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        setAllJobs((data ?? []).map(dbJobToJob));
        setJobsLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    const fetchUserData = async () => {
      const [savedRes, appsRes] = await Promise.all([
        db.from("saved_jobs").select("job_id").eq("user_id", user.id),
        db.from("applications").select("job_id").eq("user_id", user.id),
      ]);
      setSavedJobIds(new Set((savedRes.data ?? []).map((s: any) => s.job_id)));
      setAppliedJobIds(new Set((appsRes.data ?? []).map((a: any) => a.job_id)));
      setLoading(false);
    };
    fetchUserData();
  }, [user]);

  // Track internal search queries (debounced, only non-empty queries)
  useEffect(() => {
    if (!filters.q || filters.q.length < 2) return;
    const t = setTimeout(() => {
      const sid = (() => { try { return sessionStorage.getItem("tdj_sid") ?? undefined; } catch { return undefined; } })();
      fetch("/api/track", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event_type: "search", session_id: sid, path: "/jobs", metadata: { query: filters.q, type: jobType } }),
      }).catch(() => {});
    }, 800);
    return () => clearTimeout(t);
  }, [filters.q, jobType]);

  const activeFilterCount = [
    filters.q,
    filters.category,
    filters.cdl_class,
    filters.location_type,
    filters.job_type,
    filters.max_pay > 0 ? "1" : "",
    filters.posted_within,
    filters.employer,
    filters.experience,
    ...(filters.routeType ?? []),
    ...(filters.equipment ?? []),
    ...(filters.homeTime ?? []),
  ].filter(Boolean).length;

  const filteredJobs = useMemo(() => {
    let result = [...allJobs];

    // Type separation — driving vs office
    if (jobType === "driving") {
      result = result.filter((j) => !j.category || j.category === "CDL Driving");
    } else {
      result = result.filter((j) => j.category && j.category !== "CDL Driving");
    }

    // CDL class (driving only)
    if (filters.cdl_class) {
      result = result.filter((j) => (j as any).cdlClass === filters.cdl_class);
    }

    // Keyword search
    if (filters.q) {
      const terms = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
      result = result.filter((j) => {
        const text = `${j.title} ${j.company} ${j.location} ${j.description}`.toLowerCase();
        return terms.every((t) => text.includes(t));
      });
    }

    // Category
    if (filters.category) {
      result = result.filter((j) => (j.category ?? "CDL Driving") === filters.category);
    }

    // Location type
    if (filters.location_type === "remote") {
      result = result.filter((j) => /remote/i.test(j.location + " " + (j.description ?? "")));
    } else if (filters.location_type === "office") {
      result = result.filter((j) => !/remote/i.test(j.location + " " + (j.description ?? "")));
    }

    // Job type
    if (filters.job_type === "part_time") {
      result = result.filter((j) => /part[\s-]?time/i.test(j.title + " " + (j.description ?? "")));
    } else if (filters.job_type === "full_time") {
      result = result.filter((j) => !/part[\s-]?time/i.test(j.title + " " + (j.description ?? "")));
    }

    // Posted within (days)
    if (filters.posted_within && filters.posted_within !== "all") {
      const days = parseFloat(filters.posted_within);
      if (!isNaN(days)) {
        const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
        result = result.filter((j) => {
          if (!j.createdAt) return false;
          return new Date(j.createdAt) >= cutoff;
        });
      }
    }

    // Employer
    if (filters.employer) {
      result = result.filter((j) => j.company === filters.employer);
    }

    // Experience
    if (filters.experience) {
      if (filters.experience === "fresh") {
        result = result.filter((j) => !j.experienceRequired || /no exp|fresh|0 year|none/i.test(j.experienceRequired));
      } else if (filters.experience === "5plus") {
        result = result.filter((j) => /5\+|5 year|six|6/i.test(j.experienceRequired ?? ""));
      } else {
        result = result.filter((j) => j.experienceRequired?.includes(filters.experience));
      }
    }

    // Legacy route/equipment/homeTime filters
    if ((filters.routeType ?? []).length > 0) {
      result = result.filter((j) => filters.routeType.includes(j.routeType));
    }
    if ((filters.equipment ?? []).length > 0) {
      result = result.filter((j) => filters.equipment.some((e) => j.equipment.includes(e)));
    }
    if ((filters.homeTime ?? []).length > 0) {
      result = result.filter((j) => filters.homeTime.includes(j.homeTime));
    }

    // Sort
    if (sortBy === "newest") {
      result.sort((a, b) => {
        const da = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const db2 = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return db2 - da;
      });
    }

    return result;
  }, [allJobs, filters, sortBy]);

  const visibleJobs = filteredJobs.slice(0, visibleCount);
  const hasMore = visibleCount < filteredJobs.length;

  const handleQuickApply = (jobId: string) => { setApplyJobId(jobId); setApplyOpen(true); };
  const handleSave = (jobId: string) => {
    const numId = Number(jobId);
    setSavedJobIds((prev) => {
      const next = new Set(prev);
      if (next.has(numId)) next.delete(numId); else next.add(numId);
      return next;
    });
  };
  const handleApplySuccess = (jobId: string) => { setAppliedJobIds((prev) => new Set(prev).add(Number(jobId))); setApplyOpen(false); };

  if (jobsLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-brand-bg">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand-border border-t-brand-orange" />
      </div>
    );
  }

  const categoryLabel = filters.category ? `${filters.category} Jobs` : "All Trucking Jobs";
  void loading;

  return (
    <div className="min-h-screen bg-brand-bg font-sans text-brand-text">
      <SeoHead
        title={`${categoryLabel} — ${allJobs.length}+ Open Positions`}
        description="Browse CDL driving, dispatch, ELD, maintenance, safety & compliance jobs. Filter by category, salary, experience, location. Apply in 30 seconds."
        keywords="CDL jobs, truck dispatcher jobs, ELD technician jobs, DOT compliance jobs, diesel mechanic jobs, fleet manager jobs"
        canonicalUrl={`${SITE_URL}/jobs`}
        jsonLd={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          "itemListElement": filteredJobs.slice(0, 20).map((job, i) => ({
            "@type": "ListItem",
            "position": i + 1,
            "item": {
              "@type": "JobPosting",
              "title": job.title,
              "datePosted": job.createdAt ? job.createdAt.split("T")[0] : new Date().toISOString().split("T")[0],
              "description": job.description,
              "employmentType": "FULL_TIME",
              "hiringOrganization": { "@type": "Organization", "name": job.company },
              "jobLocation": { "@type": "Place", "address": { "@type": "PostalAddress", "addressLocality": job.location } },
              "url": `${SITE_URL}/jobs/${job.slug}`,
            },
          })),
        }}
      />
      <Navbar />
      <div className="mx-auto max-w-7xl px-4 py-8 md:px-10 md:py-12">
        {/* Type Switcher — driving jobs are the core product, so its tab stays
            bigger and bolder; office/support is a secondary, muted option. */}
        <div className="mb-6 flex items-center gap-3">
          <button
            onClick={() => setJobType("driving")}
            className={`flex items-center gap-2 rounded-xl px-6 py-3 text-base font-bold transition-all ${
              jobType === "driving"
                ? "bg-brand-orange text-white shadow-md"
                : "border-2 border-brand-orange bg-brand-orange-light text-brand-orange hover:bg-brand-orange hover:text-white"
            }`}
          >
            🚛 CDL Driving Jobs
          </button>
          <button
            onClick={() => setJobType("office")}
            className={`flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-all ${
              jobType === "office"
                ? "bg-brand-text text-white"
                : "border border-brand-border bg-brand-surface text-brand-text-secondary hover:text-brand-text"
            }`}
          >
            💼 Office & Support
          </button>
        </div>

        <div className="mb-6">
          <h1 className="font-heading text-3xl font-bold text-brand-text md:text-4xl">
            {jobType === "driving" ? (
              filters.cdl_class ? (
                <>CDL Class <span className="text-brand-orange">{filters.cdl_class}</span> Jobs</>
              ) : (
                <>CDL <span className="text-brand-orange">Driving Jobs</span></>
              )
            ) : (
              filters.category ? (
                <><span className="text-brand-orange">{filters.category}</span> Jobs</>
              ) : (
                <>Office & <span className="text-brand-orange">Support Jobs</span></>
              )
            )}
          </h1>
          <p className="mt-2 text-sm text-brand-text-secondary">
            {jobType === "driving"
              ? "CDL-A, CDL-B, CDL-C and owner-operator positions across the country."
              : "Dispatch, ELD & Telematics, Maintenance, Safety & Compliance, and Operations roles."}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr]">
          {/* Sidebar */}
          <div>
            <JobFilters filters={filters} onChange={setFilters} jobType={jobType} />
          </div>

          {/* Job list */}
          <div className="min-w-0">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <p className="text-sm text-brand-text-secondary">
                  <span className="font-bold text-brand-text">{filteredJobs.length}</span> jobs found
                </p>
                {activeFilterCount > 0 && (
                  <button
                    onClick={() => setFilters(DEFAULT_FILTERS)}
                    className="flex items-center gap-1 rounded-full border border-brand-orange px-2.5 py-0.5 text-xs font-semibold text-brand-orange hover:bg-brand-orange hover:text-white transition-colors"
                  >
                    <i className="ri-close-line" />
                    {activeFilterCount} filter{activeFilterCount !== 1 ? "s" : ""}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-brand-text-muted">Sort by:</label>
                <select
                  value={sortBy}
                  onChange={(e) => { setSortBy(e.target.value); setVisibleCount(24); }}
                  className="rounded-lg border border-brand-border bg-brand-surface px-3 py-1.5 text-sm text-brand-text outline-none focus:border-brand-orange"
                >
                  <option value="relevance">Relevance</option>
                  <option value="newest">Newest</option>
                </select>
              </div>
            </div>

            {filteredJobs.length === 0 ? (
              <div className="rounded-2xl border border-brand-border bg-brand-surface p-10 text-center">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand-orange-light">
                  <i className="ri-search-line text-2xl text-brand-orange" />
                </div>
                <h3 className="text-lg font-bold text-brand-text">No jobs match your filters</h3>
                <p className="mt-2 text-sm text-brand-text-secondary">
                  Try adjusting your filters or clearing all to see all positions.
                </p>
                <button
                  onClick={() => setFilters(DEFAULT_FILTERS)}
                  className="mt-4 rounded-lg bg-brand-orange px-5 py-2 text-sm font-bold text-white hover:bg-brand-orange-hover"
                >
                  Clear all filters
                </button>
              </div>
            ) : (
              <>
                <div className="grid gap-4">
                  {visibleJobs.map((job) => (
                    <JobCard
                      key={job.id}
                      job={job}
                      onApply={handleQuickApply}
                      onSave={handleSave}
                      isSaved={savedJobIds.has(Number(job.id))}
                      isApplied={appliedJobIds.has(Number(job.id))}
                    />
                  ))}
                </div>
                {hasMore && (
                  <div className="mt-8 text-center">
                    <button
                      onClick={() => setVisibleCount((n) => n + 24)}
                      className="rounded-lg border border-brand-border bg-brand-surface px-8 py-3 text-sm font-semibold text-brand-text transition-colors hover:border-brand-orange hover:text-brand-orange"
                    >
                      Load More Jobs ({filteredJobs.length - visibleCount} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <ApplyModal
        jobId={applyJobId}
        isOpen={applyOpen}
        onClose={() => setApplyOpen(false)}
        onSuccess={handleApplySuccess}
      />
      <Footer />
    </div>
  );
}
