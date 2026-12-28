import { useEffect, useState, useCallback } from "react";
import { db } from "@/lib/db";

const DOMAIN = "https://www.fleetsentry.co";

// fleetsentry.co's own static marketing pages — kept in sync with that
// repo's src/router/config.tsx by hand, since it has no backend of its own
// to introspect. Blog post URLs are added separately, from blog_posts.
const STATIC_PAGES = [
  { path: "/", label: "Home" },
  { path: "/pricing", label: "Pricing" },
  { path: "/contact", label: "Contact" },
  { path: "/compliance-portal", label: "Compliance Portal" },
  { path: "/safety-check", label: "Safety Check" },
  { path: "/about", label: "About" },
  { path: "/team", label: "Team" },
  { path: "/careers", label: "Careers" },
  { path: "/press", label: "Press" },
  { path: "/resources/fmcsa-guide", label: "FMCSA Guide" },
  { path: "/resources/hos-rules", label: "HOS Rules" },
  { path: "/resources/csa-score-basics", label: "CSA Score Basics" },
  { path: "/resources/eld-mandate-faq", label: "ELD Mandate FAQ" },
  { path: "/resources/roadside-inspection", label: "Roadside Inspection" },
  { path: "/privacy", label: "Privacy Policy" },
  { path: "/terms", label: "Terms" },
  { path: "/blog", label: "Blog (index)" },
];

interface SeoMetaRow {
  id: number;
  site: string;
  path: string;
  title: string | null;
  description: string | null;
  og_image: string | null;
}

interface BlogPostRow {
  slug: string;
  title: string;
  updated_at: string | null;
  published_at: string;
}

export default function EldSeoPanel() {
  const [metaByPath, setMetaByPath] = useState<Record<string, SeoMetaRow>>({});
  const [posts, setPosts] = useState<BlogPostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [showSitemap, setShowSitemap] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [{ data: metaRows }, { data: postRows }] = await Promise.all([
      db.from("seo_meta").select("*").eq("site", "eld"),
      db.from("blog_posts").select("slug, title, updated_at, published_at").eq("site", "eld").eq("status", "published"),
    ]);
    const map: Record<string, SeoMetaRow> = {};
    for (const row of (metaRows ?? []) as SeoMetaRow[]) map[row.path] = row;
    setMetaByPath(map);
    setPosts((postRows ?? []) as BlogPostRow[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const startEdit = (path: string) => {
    const existing = metaByPath[path];
    setDraftTitle(existing?.title ?? "");
    setDraftDescription(existing?.description ?? "");
    setEditingPath(path);
  };

  const saveEdit = async () => {
    if (!editingPath) return;
    setSaving(true);
    const existing = metaByPath[editingPath];
    const payload = { title: draftTitle.trim() || null, description: draftDescription.trim() || null, updated_at: new Date().toISOString() };
    if (existing) {
      await db.from("seo_meta").update(payload).eq("id", existing.id);
    } else {
      await db.from("seo_meta").insert({ site: "eld", path: editingPath, ...payload });
    }
    setSaving(false);
    setEditingPath(null);
    load();
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
      </div>
    );
  }

  const sitemapUrls = [
    ...STATIC_PAGES.map((p) => `${DOMAIN}${p.path === "/" ? "" : p.path}`),
    ...posts.map((p) => `${DOMAIN}/blog/${p.slug}`),
  ];

  return (
    <div className="p-6 md:p-8">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-brand-text">SEO Pages · Sentry / ELD</h1>
          <p className="mt-1 text-sm text-brand-text-secondary">
            Per-page title &amp; description for fleetsentry.co — today every page shares the same tags from its index.html.
            This feeds the real page tags once that site's build pulls from here.
          </p>
        </div>
        <button
          onClick={() => setShowSitemap(!showSitemap)}
          className="rounded-lg border border-brand-border px-4 py-2 text-sm font-semibold text-brand-text transition-colors hover:border-brand-orange hover:text-brand-orange whitespace-nowrap"
        >
          <i className="ri-file-list-3-line mr-1.5" />{showSitemap ? "Hide" : "Preview"} sitemap.xml ({sitemapUrls.length})
        </button>
      </div>

      {showSitemap && (
        <div className="mb-6 rounded-xl border border-brand-border bg-brand-surface p-4">
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-brand-text-muted">
            What fleetsentry.co's sitemap.xml should list
          </p>
          <div className="max-h-64 overflow-y-auto rounded-lg bg-background-50 p-3 font-mono text-xs text-brand-text-secondary space-y-0.5">
            {sitemapUrls.map((u) => <div key={u}>{u}</div>)}
          </div>
        </div>
      )}

      <div className="space-y-6">
        <div>
          <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-brand-text-muted">Static Pages ({STATIC_PAGES.length})</h2>
          <div className="rounded-xl border border-brand-border bg-brand-surface overflow-hidden">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-brand-border bg-background-50">
                  <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Page</th>
                  <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Title</th>
                  <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Description</th>
                  <th className="px-5 py-3 text-xs font-bold uppercase tracking-wider text-foreground-500">Actions</th>
                </tr>
              </thead>
              <tbody>
                {STATIC_PAGES.map((p) => {
                  const meta = metaByPath[p.path];
                  return (
                    <tr key={p.path} className="border-b border-brand-border/50 last:border-0 hover:bg-background-50">
                      <td className="px-5 py-3">
                        <p className="text-sm font-bold text-foreground-950">{p.label}</p>
                        <p className="text-[11px] text-foreground-400 font-mono">{p.path}</p>
                      </td>
                      <td className="px-5 py-3 text-sm text-foreground-600 max-w-xs truncate">
                        {meta?.title || <span className="italic text-foreground-400">using site default</span>}
                      </td>
                      <td className="px-5 py-3 text-sm text-foreground-600 max-w-sm truncate">
                        {meta?.description || <span className="italic text-foreground-400">using site default</span>}
                      </td>
                      <td className="px-5 py-3">
                        <button
                          onClick={() => startEdit(p.path)}
                          className="rounded-md border border-brand-border px-2 py-1 text-xs font-semibold text-foreground-600 transition-colors hover:border-accent-400 hover:text-accent-600 whitespace-nowrap"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-brand-text-muted">Blog Posts ({posts.length})</h2>
          <p className="text-sm text-brand-text-secondary">
            Blog posts use their own excerpt &amp; meta description, set on the post itself — see Blog Posts.
          </p>
        </div>
      </div>

      {editingPath && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-24">
          <div className="w-full max-w-lg rounded-2xl border border-brand-border bg-brand-surface p-6">
            <h2 className="mb-4 font-heading text-lg font-bold text-foreground-950">Edit SEO · {editingPath}</h2>
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Title</label>
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Leave blank to use the site default"
                  className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground-500">Description</label>
                <textarea
                  value={draftDescription}
                  onChange={(e) => setDraftDescription(e.target.value)}
                  rows={3}
                  placeholder="Leave blank to use the site default"
                  className="w-full rounded-lg border border-brand-border bg-background-50 px-3 py-2.5 text-sm text-foreground-950 outline-none focus:border-accent-400 resize-none"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setEditingPath(null)}
                className="rounded-lg border border-brand-border px-4 py-2.5 text-sm font-semibold text-foreground-600 transition-colors hover:border-foreground-400 whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                onClick={saveEdit}
                disabled={saving}
                className="rounded-lg bg-accent-500 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-accent-600 disabled:opacity-50 whitespace-nowrap"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
