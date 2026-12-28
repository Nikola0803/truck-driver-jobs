import { Outlet } from "react-router-dom";
import AdminSidebar from "./AdminSidebar";
import { ActiveSiteProvider } from "@/hooks/useActiveSite";

export default function AdminLayout() {
  return (
    <ActiveSiteProvider>
      <div className="flex h-screen overflow-hidden bg-background-50">
        <AdminSidebar />
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </ActiveSiteProvider>
  );
}