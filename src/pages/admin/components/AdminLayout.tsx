import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import AdminSidebar from "./AdminSidebar";
import { ActiveSiteProvider, TDJ_ONLY_ADMIN_PATHS, useActiveSite } from "@/hooks/useActiveSite";

// Redirects away from truckdriverjobs.co-only admin pages (Jobs, Aggregator,
// Directory, Recruitment CRM, the dashboard) when Sentry/ELD is the active
// workspace — e.g. a direct link or a page refresh while that site is
// selected. Lands on Enquiries, which is meaningful for either site.
function SiteScopedRedirect({ children }: { children: ReactNode }) {
  const { site } = useActiveSite();
  const location = useLocation();

  if (site === "eld" && TDJ_ONLY_ADMIN_PATHS.some((path) =>
    path === "/admin" ? location.pathname === path : (location.pathname === path || location.pathname.startsWith(`${path}/`))
  )) {
    return <Navigate to="/admin/business/contacts" replace />;
  }

  return <>{children}</>;
}

export default function AdminLayout() {
  return (
    <ActiveSiteProvider>
      <div className="flex h-screen overflow-hidden bg-background-50">
        <AdminSidebar />
        <main className="flex-1 overflow-y-auto">
          <SiteScopedRedirect>
            <Outlet />
          </SiteScopedRedirect>
        </main>
      </div>
    </ActiveSiteProvider>
  );
}