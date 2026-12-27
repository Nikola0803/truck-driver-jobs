import { useState } from "react";

export const REQUEST_CATEGORIES = [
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

interface ServiceRequestModalProps {
  onClose: () => void;
}

export default function ServiceRequestModal({ onClose }: ServiceRequestModalProps) {
  const [step, setStep] = useState<"form" | "success">("form");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState({
    name: "",
    phone: "",
    email: "",
    category: REQUEST_CATEGORIES[0],
    description: "",
    city: "",
    state: "",
    consent: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const errs: Record<string, string> = {};
    if (!data.name.trim()) errs.name = "Name is required";
    if (!data.phone.trim()) errs.phone = "Phone number is required";
    if (!data.consent) errs.consent = "You must agree to be contacted to submit";
    if (Object.keys(errs).length > 0) { setErrors(errs); return; }
    setErrors({});
    setSubmitting(true);

    try {
      const res = await fetch("/api/service-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.name,
          phone: data.phone,
          email: data.email || null,
          category: data.category,
          description: data.description || null,
          city: data.city || null,
          state: data.state || null,
        }),
      });
      if (!res.ok) {
        setError("Something went wrong. Please try again.");
        setSubmitting(false);
        return;
      }
      setStep("success");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-brand-border bg-brand-surface">
        <div className="flex shrink-0 items-center justify-between border-b border-brand-border px-6 py-4">
          <h2 className="font-heading text-lg font-bold text-brand-text">
            {step === "success" ? "Request Submitted" : "Request a Service"}
          </h2>
          <button onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full text-brand-text-secondary transition-colors hover:bg-brand-bg hover:text-brand-text">
            <i className="ri-close-line text-lg" />
          </button>
        </div>

        <div className="overflow-y-auto">
          {step === "success" ? (
            <div className="px-6 py-8 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand-orange-light">
                <i className="ri-check-line text-2xl text-brand-orange" />
              </div>
              <h3 className="font-heading mb-2 text-lg font-bold text-brand-text">Thanks, {data.name}!</h3>
              <p className="text-sm text-brand-text-secondary">
                Our team reviews every request before it goes anywhere. We'll reach out directly once it's verified.
              </p>
              <button onClick={onClose} className="mt-6 rounded-lg border border-brand-border px-6 py-2.5 text-sm font-semibold text-brand-text transition-colors hover:bg-brand-bg">
                Close
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="px-6 py-5">
              <p className="mb-4 text-xs text-brand-text-secondary">
                Tell us what you're looking for and our team will connect you with a vetted provider. Every request is reviewed first to keep this directory scam-free.
              </p>
              {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">{error}</div>}

              <div className="mb-4">
                <label className="mb-1.5 block text-sm font-medium text-brand-text">Your Name</label>
                <input type="text" value={data.name} onChange={(e) => setData({ ...data, name: e.target.value })}
                  placeholder="John Smith"
                  className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2.5 text-sm text-brand-text placeholder-brand-text-muted outline-none transition-colors focus:border-brand-orange" />
                {errors.name && <p className="mt-1 text-xs text-red-500">{errors.name}</p>}
              </div>

              <div className="mb-4">
                <label className="mb-1.5 block text-sm font-medium text-brand-text">Phone Number</label>
                <input type="tel" value={data.phone} onChange={(e) => setData({ ...data, phone: e.target.value })}
                  placeholder="(555) 123-4567"
                  className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2.5 text-sm text-brand-text placeholder-brand-text-muted outline-none transition-colors focus:border-brand-orange" />
                {errors.phone && <p className="mt-1 text-xs text-red-500">{errors.phone}</p>}
              </div>

              <div className="mb-4">
                <label className="mb-1.5 block text-sm font-medium text-brand-text">Email <span className="font-normal text-brand-text-muted">(optional)</span></label>
                <input type="email" value={data.email} onChange={(e) => setData({ ...data, email: e.target.value })}
                  placeholder="john@example.com"
                  className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2.5 text-sm text-brand-text placeholder-brand-text-muted outline-none transition-colors focus:border-brand-orange" />
              </div>

              <div className="mb-4">
                <label className="mb-1.5 block text-sm font-medium text-brand-text">What are you looking for?</label>
                <select value={data.category} onChange={(e) => setData({ ...data, category: e.target.value })}
                  className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2.5 text-sm text-brand-text outline-none transition-colors focus:border-brand-orange">
                  {REQUEST_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div className="mb-4 grid grid-cols-2 gap-3">
                <input type="text" value={data.city} onChange={(e) => setData({ ...data, city: e.target.value })}
                  placeholder="City"
                  className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2.5 text-sm text-brand-text placeholder-brand-text-muted outline-none transition-colors focus:border-brand-orange" />
                <input type="text" value={data.state} onChange={(e) => setData({ ...data, state: e.target.value })}
                  placeholder="State"
                  className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2.5 text-sm text-brand-text placeholder-brand-text-muted outline-none transition-colors focus:border-brand-orange" />
              </div>

              <div className="mb-4">
                <label className="mb-1.5 block text-sm font-medium text-brand-text">Details <span className="font-normal text-brand-text-muted">(optional)</span></label>
                <textarea value={data.description} onChange={(e) => setData({ ...data, description: e.target.value })}
                  rows={3} placeholder="What exactly do you need help with?"
                  className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2.5 text-sm text-brand-text placeholder-brand-text-muted outline-none transition-colors focus:border-brand-orange" />
              </div>

              <div className="mb-5">
                <label className={`flex items-start gap-3 cursor-pointer rounded-lg border p-3 transition-colors ${data.consent ? "border-brand-orange bg-brand-orange-light" : "border-brand-border bg-brand-bg"}`}>
                  <input type="checkbox" checked={data.consent}
                    onChange={(e) => setData({ ...data, consent: e.target.checked })}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-brand-orange" />
                  <span className="text-xs leading-relaxed text-brand-text-secondary">
                    I agree to be contacted by TruckDriverJobs.co regarding this request via phone, text, and email.
                  </span>
                </label>
                {errors.consent && <p className="mt-1 text-xs text-red-500">{errors.consent}</p>}
              </div>

              <button type="submit" disabled={submitting || !data.consent}
                className="w-full rounded-lg bg-brand-orange py-3.5 text-sm font-bold uppercase tracking-wide text-white transition-colors hover:bg-brand-orange-hover disabled:opacity-50 disabled:cursor-not-allowed">
                {submitting ? "Submitting..." : "Submit Request"}
              </button>
              <p className="mt-3 text-center text-xs text-brand-text-muted">Reviewed by our team before anything happens.</p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
