import { AdminPlatformChannelsPage, AdminPlatformWidgetsPage, AdminPlatformInboxPage } from '../Pages/admin/AdminPlatformCommunication';
import AdminPlatformBrainPage from '../Pages/admin/AdminPlatformBrainPage';
import AdminCommerceRecordPage from "../Pages/admin/AdminCommerceRecordPage";

import {
  Navigate,
  Route,
  Routes,
} from "react-router-dom";

import AdminProtectedRoute from "../components/admin/AdminProtectedRoute";
import AdminShell from "../components/admin/AdminShell";

import AdminHomePage from "../Pages/admin/AdminHomePage";
import AdminUsersPage from "../Pages/admin/AdminUsersPage";
import AdminUserDetailsPage from "../Pages/admin/AdminUserDetailsPage";

import AdminModulePage, {
  MODULES,
} from "../Pages/admin/AdminModulePage";

import AdminRecordPage from "../Pages/admin/AdminRecordPage";
import AdminContactMessagesPage from "../Pages/admin/AdminContactMessagesPage";

import {
  AdminAutomationPage,
  AdminProfilePage,
} from "../Pages/admin/AdminBusinessPages";

import AdminAiUsagePage from "../Pages/admin/AdminAiUsagePage";
import AdminReferralsPage from "../Pages/admin/AdminReferralsPage";
import AdminDeletionRequestsPage from "../Pages/admin/AdminDeletionRequestsPage";
import AdminSuggestionsPage from "../Pages/admin/AdminSuggestionsPage";
import AdminSupportTicketsPage from "../Pages/admin/AdminSupportTicketsPage";

// Product announcements
import AdminAnnouncementsPage from "../Pages/admin/AdminAnnouncementsPage";

const routeNames = {
  businesses: "businesses",

  "website-leads": "leads",

  "website-conversations": "conversations",

  billing: "billing",

  "ai-monitoring": "ai",

  channels: "channels",

  orders: "orders",

  appointments: "appointments",

  campaigns: "campaigns",

  templates: "templates",

  analytics: "analytics",

  system: "system",

  audit: "audit",
};

export default function AdminRoutes() {
  return (
    <Routes>
      <Route
        element={
          <AdminProtectedRoute>
            <AdminShell />
          </AdminProtectedRoute>
        }
      >
        <Route
          index
          element={<AdminHomePage />}
        />

        <Route
          path="users"
          element={<AdminUsersPage />}
        />

        <Route
          path="users/:userId"
          element={<AdminUserDetailsPage />}
        />

        <Route
          path="contact-messages"
          element={<AdminContactMessagesPage />}
        />

        <Route
          path="brain"
          element={<AdminPlatformBrainPage />}
        />

        <Route
          path="bellbee-channels"
          element={<AdminPlatformChannelsPage />}
        />

        <Route path="website-chat" element={<AdminPlatformWidgetsPage />} />

        <Route
          path="support-inbox"
          element={<AdminPlatformInboxPage />}
        />

        <Route
          path="automation"
          element={<AdminAutomationPage />}
        />

        <Route
          path="ai-usage"
          element={<AdminAiUsagePage />}
        />

        <Route
          path="profile"
          element={<AdminProfilePage />}
        />

        <Route
          path="deletion-requests"
          element={<AdminDeletionRequestsPage />}
        />

        <Route
          path="suggestions"
          element={<AdminSuggestionsPage />}
        />

        <Route
          path="support"
          element={<AdminSupportTicketsPage />}
        />

        {/* Product announcements - Superadmin only */}

        <Route
          path="announcements"
          element={<AdminAnnouncementsPage />}
        />

        <Route path="referrals" element={<AdminReferralsPage />} />

        {/* Existing admin modules */}

        {Object.entries(routeNames).map(([segment, key]) => (
          <Route
            key={segment}
            path={segment}
            element={
              <AdminModulePage
                moduleKey={key}
                definition={MODULES[key]}
              />
            }
          />
        ))}

        <Route
          path="orders/:recordId"
          element={
            <AdminCommerceRecordPage type="orders" />
          }
        />

        <Route
          path="appointments/:recordId"
          element={
            <AdminCommerceRecordPage type="appointments" />
          }
        />

        <Route
          path="businesses/:recordId"
          element={
            <AdminRecordPage type="businesses" />
          }
        />

        <Route
          path="website-leads/:recordId"
          element={
            <AdminRecordPage type="leads" />
          }
        />

        <Route
          path="website-conversations/:recordId"
          element={
            <AdminRecordPage type="conversations" />
          }
        />

        {/* Fallback */}

        <Route
          path="*"
          element={
            <Navigate
              to="/admin"
              replace
            />
          }
        />
      </Route>
    </Routes>
  );
}