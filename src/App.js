import './services/dashboard/advertisingReturn';
import OrganizationPage from './Pages/organization/OrganizationPage';
import TeamInvitationsPage from './Pages/organization/TeamInvitationsPage';
import TeamActivationPage from './Pages/organization/TeamActivationPage';
import { useEffect } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useParams,
} from "react-router-dom";

import Navbar from "./components/Navbar";
import Home from "./Pages/home/Home";
import Chatbot from "./components/Chatbot/Chatbot";
import Contact from "./Pages/contact/Contact";

import WhatsAppAIAgentPage from "./Pages/whatsapp/WhatsAppAIAgentPage";
import InstagramMessengerPage from "./Pages/instagram/InstagramMessengerPage";
import WebsiteChatPage from "./Pages/websitechat/WebsiteChatPage";
import OneInboxPage from "./Pages/oneInbox/OneInboxPage";

import AIAssistantPage from "./Pages/aiassistant/AIAssistantPage";
import AIBrainPage from "./Pages/aibrain/AIBrainPage";
import HumanHandoffPage from "./Pages/humanhandoff/HumanHandoffPage";

import AssistantpageAi from "./Pages/aicustomersupport/AICustomerSupportPage";
import OrdersInChatPage from "./Pages/ordersinchat/OrdersInChatPage";
import AppointmentBookingPage from "./Pages/appointmentbooking/AppointmentBookingPage";
import LeadCapturePage from "./Pages/leadcapture/LeadCapturePage";
import WhatsAppCampaignsPage from "./Pages/whatsappcampaigns/WhatsAppCampaignsPage";

import OnlineShopsPage from "./Pages/onlineshops/OnlineShopsPage";
import RestaurantsPage from "./Pages/restaurants/RestaurantsPage";
import SalonsPage from "./Pages/salons/SalonsPage";
import AutoServicesPage from "./Pages/autoservices/AutoServicesPage";

import PricingPage from "./Pages/pricing/PricingPage";
import BlogPage from "./Pages/blog/BlogPage";
import BlogPostPage from "./Pages/blog/BlogPostPage";
import HowItWorksPage from "./Pages/howitworks/HowItWorksPage";

import SignIn from "./Pages/verifyemail/signin/SignIn";
import SignUp from "./Pages/verifyemail/signin/SignUp";
import VerifyEmail from "./Pages/verifyemail/signin/VerifyEmail";
import VerifyPhone from "./Pages/verifyemail/signin/VerifyPhone";
import Onboarding from "./Pages/verifyemail/signin/Onboarding";
import ResetPassword from "./Pages/verifyemail/signin/ResetPassword";

import Dashboard from "./Pages/Dashboard";
import AdminRoutes from "./routes/AdminRoutes";

import GuestRoute from "./components/auth/GuestRoute";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import { DashboardToastProvider } from "./components/dashboard/common/DashboardToastProvider";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { isPlatformSuperadmin } from "./services/auth.api";

import NotFoundPage from "./Pages/notfound/NotFoundPage";
import TermsOfService from "./Pages/terms/TermsOfService";
import PrivacyPolicy from "./Pages/privacy/PrivacyPolicy";
import SocialDataDeletionPage from "./Pages/social/SocialDataDeletionPage";
import SocialOnboardingPage from "./Pages/social/SocialOnboardingPage";

function ScrollToHash() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (hash) {
        let sectionId;

        try {
          sectionId = decodeURIComponent(hash.slice(1));
        } catch {
          sectionId = hash.slice(1);
        }

        const element = document.getElementById(sectionId);

        if (element) {
          element.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
          return;
        }
      }

      window.scrollTo({
        top: 0,
        behavior: "auto",
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [pathname, hash]);

  return null;
}

function SocialOnboardingReturn() {
  const { search } = useLocation();
  const { user, isLoading } = useAuth();
  const incoming = new URLSearchParams(search);
  const safe = new URLSearchParams();
  for (const key of ["attempt_id", "oauth", "reason"]) {
    if (incoming.has(key)) safe.set(key, incoming.get(key));
  }
  const rootDenial = !incoming.get("attempt_id") && incoming.get("oauth") === "denied";
  if (rootDenial && isLoading) return <main role="status">Checking session…</main>;
  return <Navigate to={{ pathname: rootDenial && isPlatformSuperadmin(user) ? "/admin/channels/onboarding" : "/dashboard/facebook-instagram", search: safe.toString() ? `?${safe}` : "" }} replace />;
}

function PublicLayout({ children }) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  // The backend can redirect to / on OAuth denial when no attempt ID is known.
  if (location.pathname === "/" && params.get("oauth") === "denied") {
    return <SocialOnboardingReturn />;
  }
  return (
    <>
      <Navbar />
      {children}
      <Chatbot />
    </>
  );
}

function PlaceholderPage({ title }) {
  return (
    <main className="min-h-[70vh] bg-sorbet-cream px-5 py-20">
      <div className="mx-auto flex min-h-[55vh] max-w-5xl flex-col items-center justify-center text-center">
        <span className="px-5 py-2 mb-5 text-xs font-extrabold tracking-widest uppercase rounded-full bg-sorbet-lavender text-sorbet-green">
          Bellbee Ai
        </span>

        <h1 className="max-w-3xl text-4xl font-extrabold tracking-tight text-sorbet-green sm:text-5xl lg:text-6xl">
          {title}
        </h1>

        <p className="max-w-xl mt-5 text-base leading-relaxed text-sorbet-green/70">
          Discover how Bellbee Ai can help your business. More information about
          this page is coming soon.
        </p>
      </div>
    </main>
  );
}

function NotificationEmailRedirect() {
  const { notificationId } = useParams();

  return (
    <Navigate
      to={`/dashboard/notifications/${encodeURIComponent(notificationId)}`}
      replace
    />
  );
}

const publicPages = [
  ["/", Home],
  ["/contact", Contact],
  ["/terms-of-service", TermsOfService],
  ["/privacy-policy", PrivacyPolicy],

  ["/whatsapp-ai-agent", WhatsAppAIAgentPage],
  ["/instagram-ai-automation", InstagramMessengerPage],
  ["/website-chat", WebsiteChatPage],
  ["/omnichannel-messaging", OneInboxPage],

  ["/ai-assistant", AIAssistantPage],
  ["/ai-brain", AIBrainPage],
  ["/human-handoff", HumanHandoffPage],

  ["/ai-customer-support", AssistantpageAi],
  ["/orders-in-chat", OrdersInChatPage],
  ["/appointment-booking", AppointmentBookingPage],
  ["/lead-capture", LeadCapturePage],
  ["/whatsapp-campaigns", WhatsAppCampaignsPage],

  ["/ai-chat-for-online-shops", OnlineShopsPage],
  ["/ai-chat-for-restaurants", RestaurantsPage],
  ["/ai-chat-for-salons", SalonsPage],
  ["/ai-chat-for-auto-services", AutoServicesPage],

  ["/pricing", PricingPage],
  ["/blog", BlogPage],
  ["/blog/:slug", BlogPostPage],
  ["/how-it-works", HowItWorksPage],
];

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <DashboardToastProvider>
        <ScrollToHash />

        <Routes>
          {publicPages.map(([path, Component]) => (
            <Route
              key={path}
              path={path}
              element={
                <PublicLayout>
                  <Component />
                </PublicLayout>
              }
            />
          ))}

          <Route
            path="/messenger-ai-automation"
            element={
              <Navigate to="/instagram-ai-automation#im-messenger" replace />
            }
          />

          <Route path="/blogs" element={<Navigate to="/blog" replace />} />

          <Route path="/faqs" element={<Navigate to="/#faqs" replace />} />

          <Route
            path="/about"
            element={
              <PublicLayout>
                <PlaceholderPage title="About Us" />
              </PublicLayout>
            }
          />

          {/* Authentication */}

          <Route
            path="/signin"
            element={
              <GuestRoute>
                <SignIn />
              </GuestRoute>
            }
          />

          <Route
            path="/signup"
            element={
              <GuestRoute>
                <SignUp />
              </GuestRoute>
            }
          />

          <Route path="/verify-email" element={<VerifyEmail />} />

          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/team-activation" element={<TeamActivationPage/>}/>
          <Route path="/advertising/onboarding" element={<ProtectedRoute><Navigate to="/dashboard/advertising/onboarding" replace /></ProtectedRoute>}/>
          <Route path="/organizations" element={<ProtectedRoute><OrganizationPage/></ProtectedRoute>}/>
          <Route path="/team-invitations" element={<ProtectedRoute><TeamInvitationsPage/></ProtectedRoute>}/>

          <Route
            path="/onboarding"
            element={
              <ProtectedRoute>
                <Onboarding />
              </ProtectedRoute>
            }
          />

          <Route
            path="/verify-phone"
            element={
              <ProtectedRoute>
                <VerifyPhone />
              </ProtectedRoute>
            }
          />

          {/* Notification email deep links */}

          <Route
            path="/notifications/:notificationId"
            element={<NotificationEmailRedirect />}
          />

          <Route
            path="/notifications"
            element={<Navigate to="/dashboard/notifications" replace />}
          />

          <Route
            path="/settings/notifications"
            element={
              <Navigate to="/dashboard/settings/notifications" replace />
            }
          />

          {/* Exact backend OAuth return path; forward query to protected dashboard. */}
          <Route path="/channels/onboarding" element={<SocialOnboardingReturn />} />

          {/* Social Comments: Public Meta data deletion status & exact OAuth return path */}
          <Route path="/social/data-deletion" element={<SocialDataDeletionPage />} />
          <Route
            path="/social/onboarding"
            element={
              <ProtectedRoute>
                <SocialOnboardingPage />
              </ProtectedRoute>
            }
          />

          {/* Protected business dashboard */}

          <Route
            path="/dashboard/*"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />

          {/* Protected platform superadmin dashboard */}

          <Route path="/admin/*" element={<AdminRoutes />} />

          {/* Existing legacy redirects */}

          <Route
            path="/whatsapp"
            element={<Navigate to="/dashboard/whatsapp" replace />}
          />

          <Route
            path="/billing/plans"
            element={<Navigate to="/dashboard/billing/plans" replace />}
          />

          <Route
            path="/billing/reports"
            element={<Navigate to="/dashboard/billing/reports" replace />}
          />

          <Route
            path="/billing/payment-collection"
            element={
              <Navigate to="/dashboard/billing/payment-collection" replace />
            }
          />

          {/* Unknown routes */}

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </DashboardToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}