import { useState, useEffect } from "react";

export interface JobFilterState {
  q: string;
  category: string;
  cdl_class: string;
  location_type: string;
  job_type: string;
  max_pay: number;
  pay_period: string;
  posted_within: string;
  employer: string;
  experience: string;
  // legacy CDL-specific
  routeType: string[];
  equipment: string[];
  homeTime: string[];
}

export const DEFAULT_FILTERS: JobFilterState = {
  q: "",
  category: "",
  cdl_class: "",
  location_type: "",
  job_type: "",
  max_pay: 0,
  pay_period: "monthly",
  posted_within: "",
  employer: "",
  experience: "",
  routeType: [],
  equipment: [],
  homeTime: [],
};

interface MetaData {
  categories: { name: string; count: number }[];
  employers: string[];
  location_types: { name: string; count: number }[];
}

interface JobFiltersProps {
  filters: JobFilterState;
  onChange: (f: JobFilterState) => void;
  jobType?: "driving" | "office";
  // legacy compat — ignored
  jobs?: unknown;
  activeFilters?: unknown;
}

const PAY_MAX: Record<string, number> = {
  monthly: 12000,
  weekly: 3000,
  daily: 500,
  hourly: 60,
  yearly: 150000,
};

const OFFICE_CATEGORIES = ["Dispatch", "Maintenance", "ELD & Telematics", "Safety & Compliance", "Operations"];

function Section({
  title,
  children,
  defaultOpen = true,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-brand-border py-4">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="text-xs font-bold uppercase tracking-wider text-brand-text">
          {title}
        </span>
        <i
          className={`ri-arrow-down-s-line text-brand-text-muted transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <div className="mt-3">{children}</div>}
    </div>
  );
}

function RadioList({
  options,
  value,
  onChange,
}: {
  options: { label: string; value: string; count?: number }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      {options.map((opt) => (
        <label
          key={opt.value}
          className="flex cursor-pointer items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <span
              className={`flex h-3.5 w-3.5 items-center justify-center rounded-full border ${
                value === opt.value
                  ? "border-brand-orange bg-brand-orange"
                  : "border-brand-border bg-brand-surface"
              }`}
            >
              {value === opt.value && (
                <span className="h-1.5 w-1.5 rounded-full bg-white" />
              )}
            </span>
            <input
              type="radio"
              className="sr-only"
              checked={value === opt.value}
              onChange={() => onChange(value === opt.value ? "" : opt.value)}
            />
            <span className="text-xs text-brand-text">{opt.label}</span>
          </span>
          {opt.count !== undefined && (
            <span className="text-xs text-brand-text-muted">({opt.count})</span>
          )}
        </label>
      ))}
    </div>
  );
}

export default function JobFilters({ filters, onChange, jobType = "driving" }: JobFiltersProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [meta, setMeta] = useState<MetaData>({ categories: [], employers: [], location_types: [] });
  const [alertEmail, setAlertEmail] = useState("");
  const [alertFreq, setAlertFreq] = useState("daily");
  const [alertSaved, setAlertSaved] = useState(false);
  const [showAllEmployers, setShowAllEmployers] = useState(false);

  useEffect(() => {
    fetch(`/api/jobs/meta?type=${jobType}`)
      .then((r) => r.json())
      .then((d) => setMeta(d))
      .catch(() => {});
  }, [jobType]);

  const set = <K extends keyof JobFilterState>(key: K, val: JobFilterState[K]) => {
    onChange({ ...filters, [key]: val });
  };

  const clearAll = () => onChange(DEFAULT_FILTERS);

  const activeCount = [
    filters.q,
    filters.category,
    filters.cdl_class,
    filters.location_type,
    filters.job_type,
    filters.max_pay > 0 ? "1" : "",
    filters.posted_within,
    filters.employer,
    filters.experience,
  ].filter(Boolean).length;

  const handleSaveAlert = async () => {
    if (!alertEmail || !alertEmail.includes("@")) return;
    try {
      await fetch("/api/job-alerts/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: alertEmail,
          route_type: filters.category || null,
          equipment: filters.equipment[0] || null,
          home_time: null,
          min_pay: null,
        }),
      });
      setAlertSaved(true);
      setTimeout(() => setAlertSaved(false), 3000);
    } catch {}
  };

  const payMax = PAY_MAX[filters.pay_period] ?? 12000;
  const displayedEmployers = showAllEmployers ? meta.employers : meta.employers.slice(0, 5);

  // Office categories only (for office sidebar)
  const officeCategoryOptions = [
    { label: "All Office & Support", value: "" },
    ...OFFICE_CATEGORIES.map((name) => {
      const found = meta.categories.find((c) => c.name === name);
      return { label: name, value: name, count: found?.count };
    }),
  ];

  // CDL class options (for driving sidebar)
  const cdlClassOptions = [
    { label: "All Classes", value: "" },
    { label: "CDL Class A", value: "A" },
    { label: "CDL Class B", value: "B" },
    { label: "CDL Class C", value: "C" },
    { label: "Non-CDL", value: "Non-CDL" },
  ];

  const locationOptions = [
    ...(meta.location_types.find((l) => l.name === "Office")
      ? [{ label: "Office", value: "office", count: meta.location_types.find((l) => l.name === "Office")!.count }]
      : [{ label: "Office", value: "office" }]),
    ...(meta.location_types.find((l) => l.name === "Remote")
      ? [{ label: "Remote", value: "remote", count: meta.location_types.find((l) => l.name === "Remote")!.count }]
      : [{ label: "Remote", value: "remote" }]),
  ];

  const dateOptions = [
    { label: "Last Hour", value: "0.04" },
    { label: "Last 24 Hours", value: "1" },
    { label: "Last 7 Days", value: "7" },
    { label: "Last 14 Days", value: "14" },
    { label: "Last 30 Days", value: "30" },
    { label: "All", value: "" },
  ];

  const experienceOptions = [
    { label: "Fresh / No experience", value: "fresh" },
    { label: "1 Year", value: "1" },
    { label: "2 Years", value: "2" },
    { label: "3 Years", value: "3" },
    { label: "4 Years", value: "4" },
    { label: "5+ Years", value: "5plus" },
  ];

  const sidebar = (
    <div className="rounded-2xl border border-brand-border bg-brand-surface p-4 md:sticky md:top-6">
      {/* Header */}
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-bold text-brand-text">Filters</h3>
        {activeCount > 0 && (
          <button
            onClick={clearAll}
            className="text-xs font-semibold text-brand-orange hover:underline"
          >
            Clear all ({activeCount})
          </button>
        )}
      </div>

      {/* Job Alert */}
      <div className="mb-4 rounded-xl border border-brand-border bg-brand-bg p-3">
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-brand-text">
          Job Alert
        </p>
        <input
          type="email"
          placeholder="Your email"
          value={alertEmail}
          onChange={(e) => setAlertEmail(e.target.value)}
          className="mb-2 w-full rounded-lg border border-brand-border bg-brand-surface px-3 py-1.5 text-xs text-brand-text placeholder:text-brand-text-muted outline-none focus:border-brand-orange"
        />
        <div className="mb-2 flex gap-2">
          <label className="text-xs text-brand-text-muted self-center">Frequency</label>
          <select
            value={alertFreq}
            onChange={(e) => setAlertFreq(e.target.value)}
            className="flex-1 rounded-lg border border-brand-border bg-brand-surface px-2 py-1 text-xs text-brand-text outline-none focus:border-brand-orange"
          >
            <option value="hourly">Hourly</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </div>
        <button
          onClick={handleSaveAlert}
          className="w-full rounded-lg bg-brand-orange px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-orange-hover transition-colors"
        >
          {alertSaved ? "✓ Saved!" : "Save Job Alert"}
        </button>
      </div>

      {/* Search Keywords */}
      <Section title="Search Keywords">
        <input
          type="text"
          placeholder="Job title, skill, keyword…"
          value={filters.q}
          onChange={(e) => set("q", e.target.value)}
          className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 text-xs text-brand-text placeholder:text-brand-text-muted outline-none focus:border-brand-orange"
        />
      </Section>

      {/* CDL Class (driving only) */}
      {jobType === "driving" && (
        <Section title="CDL Class">
          <RadioList
            options={cdlClassOptions}
            value={filters.cdl_class}
            onChange={(v) => set("cdl_class", v)}
          />
        </Section>
      )}

      {/* Job Category (office only) */}
      {jobType === "office" && (
        <Section title="Job Category">
          <RadioList
            options={officeCategoryOptions}
            value={filters.category}
            onChange={(v) => set("category", v)}
          />
        </Section>
      )}

      {/* Location Type */}
      <Section title="Location">
        <div className="mb-3">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-brand-text-muted">Radius: 50 miles</span>
          </div>
          <input type="range" min={10} max={200} defaultValue={50} className="w-full accent-brand-orange" />
        </div>
        <RadioList
          options={locationOptions}
          value={filters.location_type}
          onChange={(v) => set("location_type", v)}
        />
      </Section>

      {/* Job Type */}
      <Section title="Job Type">
        <RadioList
          options={[
            { label: "Full Time", value: "full_time" },
            { label: "Part Time", value: "part_time" },
          ]}
          value={filters.job_type}
          onChange={(v) => set("job_type", v)}
        />
      </Section>

      {/* Salary */}
      <Section title="Salary">
        <div className="mb-2 flex gap-1">
          {(["monthly", "weekly", "daily", "hourly", "yearly"] as const).map((p) => (
            <button
              key={p}
              onClick={() => set("pay_period", p)}
              className={`flex-1 rounded px-1 py-1 text-[10px] font-semibold capitalize transition-colors ${
                filters.pay_period === p
                  ? "bg-brand-orange text-white"
                  : "bg-brand-bg text-brand-text-muted hover:text-brand-text"
              }`}
            >
              {p.slice(0, 2).toUpperCase()}
            </button>
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={payMax}
          step={payMax / 20}
          value={filters.max_pay || payMax}
          onChange={(e) => set("max_pay", parseInt(e.target.value))}
          className="w-full accent-brand-orange"
        />
        <div className="mt-1 text-right text-xs text-brand-text-muted">
          Up to ${(filters.max_pay || payMax).toLocaleString()}
          <span className="ml-0.5 text-[10px]">/{filters.pay_period.slice(0, 2)}</span>
        </div>
      </Section>

      {/* Date Posted */}
      <Section title="Date Posted">
        <RadioList
          options={dateOptions}
          value={filters.posted_within}
          onChange={(v) => set("posted_within", v)}
        />
      </Section>

      {/* Employer */}
      {meta.employers.length > 0 && (
        <Section title="Employer">
          <RadioList
            options={[
              { label: "All Employers", value: "" },
              ...displayedEmployers.map((e) => ({ label: e, value: e })),
            ]}
            value={filters.employer}
            onChange={(v) => set("employer", v)}
          />
          {meta.employers.length > 5 && (
            <button
              onClick={() => setShowAllEmployers((s) => !s)}
              className="mt-2 text-xs font-semibold text-brand-orange hover:underline"
            >
              {showAllEmployers ? "Show Less" : `Show More +`}
            </button>
          )}
        </Section>
      )}

      {/* Experience */}
      <Section title="Experience" defaultOpen={false}>
        <RadioList
          options={experienceOptions}
          value={filters.experience}
          onChange={(v) => set("experience", v)}
        />
      </Section>
    </div>
  );

  return (
    <>
      {/* Mobile toggle */}
      <button
        onClick={() => setMobileOpen(!mobileOpen)}
        className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl border border-brand-border bg-brand-surface px-4 py-3 text-sm font-semibold text-brand-text md:hidden"
      >
        <i className="ri-equalizer-line" />
        Filters
        {activeCount > 0 && (
          <span className="ml-1 flex h-5 w-5 items-center justify-center rounded-full bg-brand-orange text-[10px] font-bold text-white">
            {activeCount}
          </span>
        )}
      </button>
      <div className={`${mobileOpen ? "block" : "hidden"} md:block`}>{sidebar}</div>
    </>
  );
}
