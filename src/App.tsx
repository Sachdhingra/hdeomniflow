import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { DataProvider } from "@/contexts/DataContext";
import { ChatUnreadProvider } from "@/contexts/ChatUnreadContext";
import { QuoteProvider } from "@/contexts/QuoteContext";

import { PresenceProvider } from "@/contexts/PresenceContext";
import AppLayout from "@/components/AppLayout";
import Login from "@/pages/Login";
import PWAInstallPrompt from "@/components/PWAInstallPrompt";
import { Loader2 } from "lucide-react";

const AdminDashboard = lazy(() => import("@/pages/AdminDashboard"));
const SalesDashboard = lazy(() => import("@/pages/SalesDashboard"));
const SalesPipeline = lazy(() => import("@/pages/SalesPipeline"));
const ServiceDashboard = lazy(() => import("@/pages/ServiceDashboard"));
const ServiceCalendar = lazy(() => import("@/pages/ServiceCalendar"));
const ServiceClaims = lazy(() => import("@/pages/ServiceClaims"));
const FieldAgentDashboard = lazy(() => import("@/pages/FieldAgentDashboard"));
const SiteAgentDashboard = lazy(() => import("@/pages/SiteAgentDashboard"));
const SiteAgentLeads = lazy(() => import("@/pages/SiteAgentLeads"));
const AdminCategories = lazy(() => import("@/pages/AdminCategories"));
const AdminProducts = lazy(() => import("@/pages/AdminProducts"));
const ProductsView = lazy(() => import("@/pages/ProductsView"));
const ProductLibrary = lazy(() => import("@/pages/ProductLibrary"));
const SavedQuotes = lazy(() => import("@/pages/SavedQuotes"));
const AdminProductLibrary = lazy(() => import("@/pages/AdminProductLibrary"));

const LeadsBoard = lazy(() => import("@/pages/LeadsBoard"));
const LeadToDealPipeline = lazy(() => import("@/pages/LeadToDealPipeline"));
const AdminAutomation = lazy(() => import("@/pages/AdminAutomation"));
const LeadOutreach = lazy(() => import("@/pages/LeadOutreach"));
const AdminMessageTemplates = lazy(() => import("@/pages/AdminMessageTemplates"));
const AdminFunnelAnalytics = lazy(() => import("@/pages/AdminFunnelAnalytics"));
const AccountsApprovals = lazy(() => import("@/pages/AccountsApprovals"));
const ServiceHeadPendingApprovals = lazy(() => import("@/pages/ServiceHeadPendingApprovals"));
const AdminOrdersDashboard = lazy(() => import("@/pages/AdminOrdersDashboard"));
const ChatPage = lazy(() => import("@/pages/ChatPage"));
const AIAssistantPage = lazy(() => import("@/pages/AIAssistantPage"));
const JarvisPage = lazy(() => import("@/pages/JarvisPage"));
const MyDayCoach = lazy(() => import("@/pages/MyDayCoach"));
const ActionQueue = lazy(() => import("@/pages/ActionQueue"));
const VisitTargets = lazy(() => import("@/pages/VisitTargets"));
const AdminCoachEfficiency = lazy(() => import("@/pages/AdminCoachEfficiency"));
const AdminDaySummary = lazy(() => import("@/pages/AdminDaySummary"));
const AttendancePage = lazy(() => import("@/pages/AttendancePage"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const FeedbackKiosk = lazy(() => import("@/pages/FeedbackKiosk"));
const FeedbackAnalyticsDashboard = lazy(() => import("@/pages/FeedbackAnalyticsDashboard"));
const AdminSchemeBanners = lazy(() => import("@/pages/AdminSchemeBanners"));
const AdminLoginBanners = lazy(() => import("@/pages/AdminLoginBanners"));
const AdminWebsiteGallery = lazy(() => import("@/pages/AdminWebsiteGallery"));
const AdminGemBids = lazy(() => import("@/pages/AdminGemBids"));
const AdminPushNotifications = lazy(() => import("@/pages/AdminPushNotifications"));
const AdminCompanyPurchases = lazy(() => import("@/pages/AdminCompanyPurchases"));
const AdminSuppliers = lazy(() => import("@/pages/AdminSuppliers"));
const ProfileViewScreen = lazy(() => import("@/pages/ProfileViewScreen"));
const ProfileEditScreen = lazy(() => import("@/pages/ProfileEditScreen"));
const StaffDirectory = lazy(() => import("@/pages/StaffDirectory"));
const MonthlyLeaderboard = lazy(() => import("@/pages/MonthlyLeaderboard"));
const EliteCustomers = lazy(() => import("@/pages/EliteCustomers"));
const CardBillEntries = lazy(() => import("@/pages/CardBillEntries"));
const LoyaltyPoints = lazy(() => import("@/pages/LoyaltyPoints"));
const LoyaltyDashboard = lazy(() => import("@/pages/LoyaltyDashboard"));
const InventoryManager = lazy(() => import("@/pages/InventoryManager"));
const KreationX3Calculator = lazy(() => import("@/pages/KreationX3Calculator"));
const LogisticsCalculator = lazy(() => import("@/pages/LogisticsCalculator"));
const LogisticsCalculatorSettings = lazy(() => import("@/pages/LogisticsCalculatorSettings"));
const LogisticsHistory = lazy(() => import("@/pages/LogisticsHistory"));
const LiveTracking = lazy(() => import("@/pages/LiveTracking"));
const OAuthConsent = lazy(() => import("@/pages/OAuthConsent"));
import KioskModeWrapper from "@/components/kiosk/KioskModeWrapper";
import ProfileGate from "@/components/staff/ProfileGate";

const PageLoader = () => (
  <div className="flex items-center justify-center py-20">
    <Loader2 className="w-6 h-6 animate-spin text-primary" />
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 0,
      gcTime: 5 * 60 * 1000,
      refetchOnWindowFocus: true,
      retry: 2,
    },
  },
});

const AppRoutes = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) return <Login />;

  const renderRoutes = () => {
    switch (user.role) {
      case "admin":
        return (
          <>
            <Route path="/" element={<AdminDashboard />} />
            <Route path="/sales" element={<SalesDashboard />} />
            <Route path="/service" element={<ServiceDashboard />} />
            <Route path="/field-agents" element={<FieldAgentDashboard />} />
            <Route path="/site-agents" element={<SiteAgentDashboard />} />
            <Route path="/site-agent-leads" element={<SiteAgentLeads />} />
            <Route path="/categories" element={<AdminCategories />} />
            <Route path="/products" element={<AdminProducts />} />
            <Route path="/admin/products" element={<AdminProducts />} />
            <Route path="/leads/board" element={<LeadsBoard />} />
            <Route path="/leads/deals" element={<LeadToDealPipeline />} />
            <Route path="/admin/automation" element={<AdminAutomation />} />
            <Route path="/outreach" element={<LeadOutreach />} />
            <Route path="/admin/templates" element={<AdminMessageTemplates />} />
            <Route path="/admin/coach-efficiency" element={<AdminCoachEfficiency />} />
            <Route path="/admin/visit-targets" element={<VisitTargets />} />
            <Route path="/action-queue" element={<ActionQueue />} />
            <Route path="/admin/day-summary" element={<AdminDaySummary />} />
            <Route path="/admin/funnel-analytics" element={<AdminFunnelAnalytics />} />
            <Route path="/accounts/approvals" element={<AccountsApprovals />} />
            <Route path="/admin/orders" element={<AdminOrdersDashboard />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/ai-assistant" element={<AIAssistantPage />} />
            <Route path="/jarvis" element={<JarvisPage />} />
            <Route path="/admin/feedback" element={<FeedbackAnalyticsDashboard />} />
            <Route path="/dashboard/feedback-analytics" element={<FeedbackAnalyticsDashboard />} />
            <Route path="/admin/kiosk-banners" element={<AdminSchemeBanners />} />
            <Route path="/admin/login-banners" element={<AdminLoginBanners />} />
            <Route path="/admin/website-gallery" element={<AdminWebsiteGallery />} />
            <Route path="/admin/push-notifications" element={<AdminPushNotifications />} />
            <Route path="/accounts/purchases" element={<AdminCompanyPurchases />} />
            <Route path="/accounts/suppliers" element={<AdminSuppliers />} />
            <Route path="/calendar" element={<ServiceCalendar />} />
            <Route path="/admin/live-tracking" element={<LiveTracking />} />
            <Route path="/kreation-x3" element={<KreationX3Calculator />} />
          </>
        );
      case "accounts":
        return (
          <>
            <Route path="/" element={<AccountsApprovals />} />
            <Route path="/accounts/approvals" element={<AccountsApprovals />} />
            <Route path="/accounts/purchases" element={<AdminCompanyPurchases />} />
            <Route path="/accounts/suppliers" element={<AdminSuppliers />} />
            <Route path="/products" element={<ProductsView />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/my-day" element={<MyDayCoach />} />
            <Route path="/action-queue" element={<ActionQueue />} />
            <Route path="/jarvis" element={<JarvisPage />} />
          </>
        );
      case "sales":
        return (
          <>
            <Route path="/" element={<SalesDashboard />} />
            <Route path="/leads" element={<SalesDashboard />} />
            <Route path="/leads/board" element={<LeadsBoard />} />
            <Route path="/leads/deals" element={<LeadToDealPipeline />} />
            <Route path="/pipeline" element={<SalesPipeline />} />
            <Route path="/outreach" element={<LeadOutreach />} />
            <Route path="/products" element={<ProductsView />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/ai-assistant" element={<AIAssistantPage />} />
            <Route path="/my-day" element={<MyDayCoach />} />
            <Route path="/action-queue" element={<ActionQueue />} />
            <Route path="/jarvis" element={<JarvisPage />} />
            <Route path="/calendar" element={<ServiceCalendar />} />
            <Route path="/kreation-x3" element={<KreationX3Calculator />} />
          </>
        );
      case "service_head":
        return (
          <>
            <Route path="/" element={<ServiceDashboard />} />
            <Route path="/service-jobs" element={<ServiceDashboard />} />
            <Route path="/pending-approvals" element={<ServiceHeadPendingApprovals />} />
            <Route path="/claims" element={<ServiceClaims />} />
            <Route path="/calendar" element={<ServiceCalendar />} />
            <Route path="/products" element={<ProductsView />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/my-day" element={<MyDayCoach />} />
            <Route path="/action-queue" element={<ActionQueue />} />
            <Route path="/ai-assistant" element={<AIAssistantPage />} />
            <Route path="/jarvis" element={<JarvisPage />} />
          </>
        );
      case "field_agent":
        return (
          <>
            <Route path="/" element={<FieldAgentDashboard />} />
            <Route path="/map" element={<FieldAgentDashboard />} />
          </>
        );
      case "site_agent":
        return (
          <>
            <Route path="/" element={<SiteAgentDashboard />} />
            <Route path="/site-visits" element={<SiteAgentDashboard />} />
            <Route path="/my-leads" element={<SalesDashboard />} />
            <Route path="/products" element={<ProductsView />} />
          </>
        );
      default:
        return <Route path="/" element={<NotFound />} />;
    }
  };

  return (
    <AppLayout>
      <ProfileGate>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            {renderRoutes()}
            <Route path="/attendance" element={<AttendancePage />} />
            <Route path="/admin/gem-bids" element={<AdminGemBids />} />
            <Route path="/profile" element={<ProfileViewScreen />} />
            <Route path="/profile/edit" element={<ProfileEditScreen />} />
            <Route path="/profile/setup" element={<ProfileEditScreen />} />
            <Route path="/directory" element={<StaffDirectory />} />
            <Route path="/dashboard/leaderboard" element={<MonthlyLeaderboard />} />
            <Route path="/elite-customers" element={<EliteCustomers />} />
            <Route path="/card-bills" element={<CardBillEntries />} />
            <Route path="/loyalty-points" element={<LoyaltyPoints />} />
            <Route path="/loyalty-dashboard" element={<LoyaltyDashboard />} />
            <Route path="/inventory" element={<InventoryManager />} />
            <Route path="/logistics-calculator" element={<LogisticsCalculator />} />
            <Route path="/logistics-calculator/history" element={<LogisticsHistory />} />
            <Route path="/logistics-calculator/settings" element={<LogisticsCalculatorSettings />} />
            <Route path="/product-library" element={<ProductLibrary />} />
            <Route path="/product-library/quotes" element={<SavedQuotes />} />
            <Route path="/admin/product-library" element={<AdminProductLibrary />} />

            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ProfileGate>
    </AppLayout>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner position="top-right" richColors closeButton />
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/feedback" element={<FeedbackKiosk />} />
            <Route path="/feedback/exit" element={<FeedbackKiosk />} />
            <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />
            <Route
              path="/kiosk/feedback"
              element={
                <KioskModeWrapper enableAutoReset resetTimeoutMinutes={5} resetPath="/kiosk/feedback">
                  <FeedbackKiosk />
                </KioskModeWrapper>
              }
            />
            <Route
              path="/*"
              element={
                <AuthProvider>
                  <DataProvider>
                    <ChatUnreadProvider>
                      <PresenceProvider>
                        <QuoteProvider>
                          <AppRoutes />
                          <PWAInstallPrompt />
                        </QuoteProvider>
                      </PresenceProvider>

                    </ChatUnreadProvider>
                  </DataProvider>
                </AuthProvider>
              }
            />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
