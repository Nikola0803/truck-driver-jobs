import { lazy, Suspense, type ReactNode } from "react";
import type { RouteObject } from "react-router-dom";
import AuthGuard from "@/components/feature/AuthGuard";
import AdminGuard from "@/components/feature/AdminGuard";
import NotFound from "../pages/NotFound";
import Home from "../pages/home/page";
import JobsList from "../pages/jobs/page";
import JobDetail from "../pages/job-detail/page";
import Login from "../pages/login/page";
import Signup from "../pages/signup/page";
import ForgotPassword from "../pages/forgot-password/page";
import Blog from "../pages/blog/page";
import BlogPost from "../pages/blog-post/page";
import ForFleets from "../pages/for-fleets/page";
import Dashboard from "../pages/dashboard/page";
import PrivacyPolicy from "../pages/privacy/page";
import MatchPage from "../pages/match/page";
import CdlJobsPage from "../pages/cdl-jobs/page";
import Directory from "../pages/directory/page";

// Admin pages are loaded lazily so their ~600KB bundle never ships to
// public visitors — only to signed-in admins who actually navigate to /admin.
const AdminLayout = lazy(() => import("@/pages/admin/components/AdminLayout"));
const AdminDashboard = lazy(() => import("../pages/admin/dashboard/page"));
const AdminDrivers = lazy(() => import("../pages/admin/drivers/page"));
const CampaignsList = lazy(() => import("../pages/admin/campaigns/page"));
const CampaignDetail = lazy(() => import("../pages/admin/campaigns/detail/page"));
const GroupsList = lazy(() => import("../pages/admin/groups/page"));
const QueuePage = lazy(() => import("../pages/admin/queue/page"));
const AnalyticsPage = lazy(() => import("../pages/admin/analytics/page"));
const AnalyticsLive = lazy(() => import("../pages/admin/analytics/live"));
const AnalyticsSources = lazy(() => import("../pages/admin/analytics/sources"));
const AnalyticsFunnel = lazy(() => import("../pages/admin/analytics/funnel"));
const AnalyticsSessions = lazy(() => import("../pages/admin/analytics/sessions"));
const AnalyticsRankings = lazy(() => import("../pages/admin/analytics/rankings"));
const AnalyticsGoals = lazy(() => import("../pages/admin/analytics/goals"));
const AnalyticsMap = lazy(() => import("../pages/admin/analytics/map"));
const BlogManager = lazy(() => import("../pages/admin/blog/page"));
const SeoPages = lazy(() => import("../pages/admin/seo/page"));
const AdminJobs = lazy(() => import("../pages/admin/jobs/page"));
const ScraperPage = lazy(() => import("../pages/admin/scraper/page"));
const AdminLeads = lazy(() => import("../pages/admin/leads/page"));
const AdminUsers = lazy(() => import("../pages/admin/users/page"));
const DirectoryManager = lazy(() => import("../pages/admin/directory/page"));
const BusinessContacts = lazy(() => import("../pages/admin/business/contacts/page"));
const OutreachCampaigns = lazy(() => import("../pages/admin/business/outreach/page"));

function AdminFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-orange border-t-transparent" />
    </div>
  );
}

function withSuspense(node: ReactNode) {
  return <Suspense fallback={<AdminFallback />}>{node}</Suspense>;
}

const routes: RouteObject[] = [
  {
    path: "/",
    element: <Home />,
  },
  {
    path: "/jobs",
    element: <JobsList />,
  },
  {
    path: "/jobs/:id",
    element: <JobDetail />,
  },
  {
    path: "/login",
    element: <Login />,
  },
  {
    path: "/signup",
    element: <Signup />,
  },
  {
    path: "/forgot-password",
    element: <ForgotPassword />,
  },
  {
    path: "/dashboard",
    element: (
      <AuthGuard>
        <Dashboard />
      </AuthGuard>
    ),
  },
  {
    path: "/admin",
    element: withSuspense(
      <AdminGuard>
        <AdminLayout />
      </AdminGuard>
    ),
    children: [
      { index: true, element: withSuspense(<AdminDashboard />) },
      { path: "drivers", element: withSuspense(<AdminDrivers />) },
      { path: "campaigns", element: withSuspense(<CampaignsList />) },
      { path: "campaigns/:id", element: withSuspense(<CampaignDetail />) },
      { path: "groups", element: withSuspense(<GroupsList />) },
      { path: "queue", element: withSuspense(<QueuePage />) },
      { path: "analytics", element: withSuspense(<AnalyticsPage />) },
      { path: "analytics/live", element: withSuspense(<AnalyticsLive />) },
      { path: "analytics/sources", element: withSuspense(<AnalyticsSources />) },
      { path: "analytics/funnel", element: withSuspense(<AnalyticsFunnel />) },
      { path: "analytics/sessions", element: withSuspense(<AnalyticsSessions />) },
      { path: "analytics/rankings", element: withSuspense(<AnalyticsRankings />) },
      { path: "analytics/goals", element: withSuspense(<AnalyticsGoals />) },
      { path: "analytics/map", element: withSuspense(<AnalyticsMap />) },
      { path: "jobs", element: withSuspense(<AdminJobs />) },
      { path: "blog", element: withSuspense(<BlogManager />) },
      { path: "directory", element: withSuspense(<DirectoryManager />) },
      { path: "seo", element: withSuspense(<SeoPages />) },
      { path: "scraper", element: withSuspense(<ScraperPage />) },
      { path: "leads", element: withSuspense(<AdminLeads />) },
      { path: "users", element: withSuspense(<AdminUsers />) },
      { path: "business/contacts", element: withSuspense(<BusinessContacts />) },
      { path: "business/outreach", element: withSuspense(<OutreachCampaigns />) },
    ],
  },
  {
    path: "/blog",
    element: <Blog />,
  },
  {
    path: "/blog/:slug",
    element: <BlogPost />,
  },
  {
    path: "/for-fleets",
    element: <ForFleets />,
  },
  {
    path: "/privacy",
    element: <PrivacyPolicy />,
  },
  {
    path: "/match",
    element: <MatchPage />,
  },
  {
    path: "/cdl-jobs/:slug",
    element: <CdlJobsPage />,
  },
  {
    path: "/directory",
    element: <Directory />,
  },
  {
    path: "*",
    element: <NotFound />,
  },
];

export default routes;
