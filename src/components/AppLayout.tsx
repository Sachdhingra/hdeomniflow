import { ReactNode, useState } from "react";
import { useAuth, UserRole } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { NavLink, useLocation } from "react-router-dom";
import {
  Building2, LayoutDashboard, Users, Wrench, Navigation, MapPin,
  LogOut, Menu, X, ChevronRight, CalendarDays, BarChart3,
  ClipboardList, FileText, MapPinned, FolderTree, Package, KanbanSquare, Bot, ShieldCheck, MessageSquare, TrendingUp, ShoppingBag, MessagesSquare, Sparkles, Clock, Star, Receipt, Trophy, UserCircle, BookUser, Boxes, Truck, Calculator, DoorOpen, CreditCard, Coins, BarChart2, AudioLines, BellRing, LibraryBig, MonitorPlay, GalleryHorizontalEnd, Globe, ListChecks
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useStaffProfile } from "@/hooks/useStaffProfile";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import NotificationPanel from "@/components/NotificationPanel";
import NetworkStatusBadge from "@/components/NetworkStatusBadge";
import ChatNotifier from "@/components/ChatNotifier";
import ChatArrivalFlash from "@/components/ChatArrivalFlash";
import LeadNotifier from "@/components/LeadNotifier";
import OrderNotifier from "@/components/OrderNotifier";
import OrderActionBanner from "@/components/OrderActionBanner";
import AttendanceClockButton from "@/components/AttendanceClockButton";
import DiscountCalculator from "@/components/DiscountCalculator";
import { useChatUnread } from "@/contexts/ChatUnreadContext";
import { useFieldAgentDuty } from "@/hooks/useFieldAgentDuty";
import FieldAgentGpsGuard from "@/components/FieldAgentGpsGuard";
import JarvisFloatingButton from "@/components/JarvisFloatingButton";
import QueueAlerts from "@/components/QueueAlerts";
import AdminDaySummaryPopup from "@/components/admin/AdminDaySummaryPopup";
import MorningBriefing from "@/components/MorningBriefing";
import LoyaltyAlertNotifier from "@/components/LoyaltyAlertNotifier";
import StaffPushRegistrar from "@/components/StaffPushRegistrar";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Admin",
  sales: "Sales",
  service_head: "Service Head",
  field_agent: "Field Agent",
  site_agent: "Site Agent",
  accounts: "Accounts",
};

const AppLayout = ({ children }: { children: ReactNode }) => {
  const { user, logout, forceLogout } = useAuth();
  const { profile } = useStaffProfile();
  const { notifications, error, summary } = useData();
  const { totalUnread: chatUnread } = useChatUnread();
  const { isOnDuty, isFieldAgent } = useFieldAgentDuty();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (!user) return null;

  // During field agent duty hours, suppress logout controls entirely.
  const hideLogout = isFieldAgent && isOnDuty;

  const overdueCount = summary.overdueLeads;
  const pendingJobCount = summary.pendingJobs;
  const myUnread = notifications.filter(n => (n.user_id === user.id || user.role === "admin") && !n.read).length;

  const ELITE_NAV: NavItem = { to: "/elite-customers", label: "Elite Customers", icon: <Star className="w-5 h-5 text-amber-500" /> };
  const CARD_BILLS_NAV: NavItem = { to: "/card-bills", label: "Card Bill Entries", icon: <CreditCard className="w-5 h-5" /> };
  const LOYALTY_POINTS_NAV: NavItem = { to: "/loyalty-points", label: "Loyalty Points", icon: <Coins className="w-5 h-5" /> };
  const LOYALTY_DASHBOARD_NAV: NavItem = { to: "/loyalty-dashboard", label: "Loyalty Overview", icon: <BarChart2 className="w-5 h-5" /> };
  const INVENTORY_NAV: NavItem = { to: "/inventory", label: "Inventory", icon: <Boxes className="w-5 h-5" /> };
  const LOGISTICS_NAV: NavItem = { to: "/logistics-calculator", label: "Logistics Calculator", icon: <Calculator className="w-5 h-5" /> };
  const KREATION_X3_NAV: NavItem = { to: "/kreation-x3", label: "Kreation X3 Calculator", icon: <DoorOpen className="w-5 h-5" /> };
  const PRODUCT_LIBRARY_NAV: NavItem = { to: "/product-library", label: "Product Library", icon: <LibraryBig className="w-5 h-5" /> };

  const NAV_ITEMS: Record<UserRole, NavItem[]> = {
    admin: [
      { to: "/", label: "Dashboard", icon: <LayoutDashboard className="w-5 h-5" /> },
      PRODUCT_LIBRARY_NAV,
      KREATION_X3_NAV,
      { to: "/sales", label: "Sales", icon: <Users className="w-5 h-5" />, badge: overdueCount || undefined },
      { to: "/leads/board", label: "Leads Board", icon: <KanbanSquare className="w-5 h-5" /> },
      { to: "/leads/deals", label: "Lead-to-Deal", icon: <TrendingUp className="w-5 h-5" /> },
      { to: "/outreach", label: "Follow-up Outreach", icon: <MessageSquare className="w-5 h-5" /> },
      ELITE_NAV,
      CARD_BILLS_NAV,
      LOYALTY_POINTS_NAV,
      LOYALTY_DASHBOARD_NAV,
      INVENTORY_NAV,
      LOGISTICS_NAV,
      { to: "/service", label: "Service", icon: <Wrench className="w-5 h-5" />, badge: pendingJobCount || undefined },
      { to: "/calendar", label: "Dispatch Calendar", icon: <CalendarDays className="w-5 h-5" /> },
      { to: "/admin/live-tracking", label: "Live Tracking", icon: <MapPinned className="w-5 h-5" /> },
      { to: "/accounts/approvals", label: "Accounts Approvals", icon: <ShieldCheck className="w-5 h-5" /> },
      { to: "/accounts/purchases", label: "Company Purchases", icon: <Receipt className="w-5 h-5" /> },
      { to: "/accounts/suppliers", label: "Suppliers", icon: <Truck className="w-5 h-5" /> },
      { to: "/field-agents", label: "Field Agents", icon: <Navigation className="w-5 h-5" /> },
      { to: "/site-agents", label: "Site Agents", icon: <MapPin className="w-5 h-5" /> },
      { to: "/categories", label: "Categories", icon: <FolderTree className="w-5 h-5" /> },
      { to: "/products", label: "Products", icon: <Package className="w-5 h-5" /> },
      { to: "/admin/product-library", label: "Product Library Admin", icon: <LibraryBig className="w-5 h-5" /> },
      { to: "/admin/automation", label: "Automation", icon: <Bot className="w-5 h-5" /> },
      { to: "/admin/gem-bids", label: "GeM Bids", icon: <Building2 className="w-5 h-5" /> },
      { to: "/admin/push-notifications", label: "Push Notifications", icon: <BellRing className="w-5 h-5" /> },
      { to: "/admin/templates", label: "WhatsApp Templates", icon: <MessageSquare className="w-5 h-5" /> },
      { to: "/admin/day-summary", label: "Day Summary", icon: <ClipboardList className="w-5 h-5" /> },
      { to: "/admin/coach-efficiency", label: "Coach Efficiency", icon: <Sparkles className="w-5 h-5" /> },
      { to: "/admin/visit-targets", label: "Visit Targets", icon: <TrendingUp className="w-5 h-5" /> },
      { to: "/action-queue", label: "Action Queue", icon: <ListChecks className="w-5 h-5" /> },
      { to: "/admin/funnel-analytics", label: "Funnel Analytics", icon: <TrendingUp className="w-5 h-5" /> },
      { to: "/admin/orders", label: "Orders", icon: <ShoppingBag className="w-5 h-5" /> },
      { to: "/admin/feedback", label: "Customer Feedback", icon: <Star className="w-5 h-5" /> },
      { to: "/admin/kiosk-banners", label: "Kiosk Banners", icon: <MonitorPlay className="w-5 h-5" /> },
      { to: "/admin/login-banners", label: "Login Banners", icon: <GalleryHorizontalEnd className="w-5 h-5" /> },
      { to: "/admin/website-gallery", label: "Website Gallery", icon: <Globe className="w-5 h-5" /> },
      { to: "/chat", label: "Chat", icon: <MessagesSquare className="w-5 h-5" />, badge: chatUnread || undefined },
      { to: "/ai-assistant", label: "AI Assistant", icon: <Sparkles className="w-5 h-5" /> },
      { to: "/jarvis", label: "Jarvis Voice", icon: <AudioLines className="w-5 h-5" /> },
    ],
    sales: [
      { to: "/", label: "Dashboard", icon: <LayoutDashboard className="w-5 h-5" />, badge: overdueCount || undefined },
      PRODUCT_LIBRARY_NAV,
      KREATION_X3_NAV,
      { to: "/leads", label: "My Leads", icon: <ClipboardList className="w-5 h-5" /> },
      { to: "/leads/board", label: "Leads Board", icon: <KanbanSquare className="w-5 h-5" /> },
      { to: "/leads/deals", label: "Lead-to-Deal", icon: <TrendingUp className="w-5 h-5" /> },
      { to: "/outreach", label: "Follow-up Outreach", icon: <MessageSquare className="w-5 h-5" /> },
      ELITE_NAV,
      CARD_BILLS_NAV,
      LOYALTY_POINTS_NAV,   // read-only for sales: approving is limited to admin/accounts on the page and by RLS
      INVENTORY_NAV,
      LOGISTICS_NAV,
      { to: "/pipeline", label: "Pipeline", icon: <BarChart3 className="w-5 h-5" /> },
      { to: "/calendar", label: "Dispatch Calendar", icon: <CalendarDays className="w-5 h-5" /> },
      { to: "/products", label: "Products", icon: <Package className="w-5 h-5" /> },
      { to: "/chat", label: "Chat", icon: <MessagesSquare className="w-5 h-5" />, badge: chatUnread || undefined },
      { to: "/my-day", label: "My Day Coach", icon: <Sparkles className="w-5 h-5" /> },
      { to: "/action-queue", label: "Action Queue", icon: <ListChecks className="w-5 h-5" /> },
      { to: "/ai-assistant", label: "AI Assistant", icon: <Sparkles className="w-5 h-5" /> },
      { to: "/jarvis", label: "Jarvis Voice", icon: <AudioLines className="w-5 h-5" /> },
    ],
    service_head: [
      { to: "/", label: "Dashboard", icon: <LayoutDashboard className="w-5 h-5" />, badge: pendingJobCount || undefined },
      { to: "/service-jobs", label: "Service Jobs", icon: <Wrench className="w-5 h-5" /> },
      { to: "/pending-approvals", label: "Pending Approvals", icon: <ShieldCheck className="w-5 h-5" /> },
      ELITE_NAV,
      INVENTORY_NAV,
      LOGISTICS_NAV,
      { to: "/claims", label: "Claims", icon: <FileText className="w-5 h-5" /> },
      { to: "/calendar", label: "Calendar", icon: <CalendarDays className="w-5 h-5" /> },
      { to: "/products", label: "Products", icon: <Package className="w-5 h-5" /> },
      { to: "/chat", label: "Chat", icon: <MessagesSquare className="w-5 h-5" />, badge: chatUnread || undefined },
      { to: "/my-day", label: "My Day Coach", icon: <Sparkles className="w-5 h-5" /> },
      { to: "/action-queue", label: "Action Queue", icon: <ListChecks className="w-5 h-5" /> },
      { to: "/ai-assistant", label: "AI Assistant", icon: <Sparkles className="w-5 h-5" /> },
      { to: "/jarvis", label: "Jarvis Voice", icon: <AudioLines className="w-5 h-5" /> },
    ],
    field_agent: [
      { to: "/", label: "My Jobs", icon: <Wrench className="w-5 h-5" /> },
      { to: "/map", label: "Map", icon: <MapPinned className="w-5 h-5" /> },
    ],
    site_agent: [
      { to: "/", label: "Dashboard", icon: <LayoutDashboard className="w-5 h-5" /> },
      { to: "/site-visits", label: "Site Visits", icon: <MapPin className="w-5 h-5" /> },
      { to: "/my-leads", label: "My Leads", icon: <ClipboardList className="w-5 h-5" /> },
      { to: "/products", label: "Products", icon: <Package className="w-5 h-5" /> },
    ],
    accounts: [
      { to: "/", label: "Approvals", icon: <ShieldCheck className="w-5 h-5" /> },
      { to: "/accounts/approvals", label: "All Approvals", icon: <ClipboardList className="w-5 h-5" /> },
      ELITE_NAV,
      CARD_BILLS_NAV,
      LOYALTY_POINTS_NAV,
      LOYALTY_DASHBOARD_NAV,
      { to: "/accounts/purchases", label: "Company Purchases", icon: <Receipt className="w-5 h-5" /> },
      { to: "/accounts/suppliers", label: "Suppliers", icon: <Truck className="w-5 h-5" /> },
      INVENTORY_NAV,
      LOGISTICS_NAV,
      { to: "/products", label: "Products", icon: <Package className="w-5 h-5" /> },
      { to: "/chat", label: "Chat", icon: <MessagesSquare className="w-5 h-5" />, badge: chatUnread || undefined },
      { to: "/my-day", label: "My Day Coach", icon: <Sparkles className="w-5 h-5" /> },
      { to: "/action-queue", label: "Action Queue", icon: <ListChecks className="w-5 h-5" /> },
      { to: "/jarvis", label: "Jarvis Voice", icon: <AudioLines className="w-5 h-5" /> },
    ],
  };

  const ATTENDANCE_ITEM: NavItem = { to: "/attendance", label: "Attendance", icon: <Clock className="w-5 h-5" /> };
  const DIRECTORY_ITEM: NavItem = { to: "/directory", label: "Directory", icon: <BookUser className="w-5 h-5" /> };
  const LEADERBOARD_ITEM: NavItem = { to: "/dashboard/leaderboard", label: "Leaderboard", icon: <Trophy className="w-5 h-5" /> };
  const PROFILE_ITEM: NavItem = { to: "/profile", label: "My Profile", icon: <UserCircle className="w-5 h-5" /> };
  const showLeaderboard = ["admin", "sales", "service_head", "accounts"].includes(user.role);
  const navItems = [
    ...NAV_ITEMS[user.role],
    ATTENDANCE_ITEM,
    DIRECTORY_ITEM,
    ...(showLeaderboard ? [LEADERBOARD_ITEM] : []),
    PROFILE_ITEM,
  ];

  return (
    <div className="min-h-screen flex bg-background">
      {/* Admins and sales reps are asked to turn on notifications, so check-ins from the
          sales coach, chat and lead alerts reach them when the app is closed. */}
      {(user.role === "admin" || user.role === "sales" || user.role === "service_head" || user.role === "accounts") && <StaffPushRegistrar />}
      <ChatNotifier />
      <LeadNotifier />
      <OrderNotifier />
      <LoyaltyAlertNotifier />
      <ChatArrivalFlash />
      {sidebarOpen && (
        <div className="fixed inset-0 bg-foreground/20 z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      <aside className={`fixed lg:sticky top-0 left-0 h-screen w-64 gradient-sidebar z-50 flex flex-col transition-transform duration-200 ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}>
        <div className="p-4 flex items-center gap-2 border-b border-sidebar-border">
          <div className="gradient-primary rounded-lg p-1.5">
            <Building2 className="w-5 h-5 text-primary-foreground" />
          </div>
          <span className="text-lg font-bold text-sidebar-foreground tracking-tight">FurnCRM</span>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden ml-auto text-sidebar-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-sidebar-accent text-sidebar-primary-foreground"
                    : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent/50"
                }`
              }
            >
              {item.icon}
              {item.label}
              {item.badge && item.badge > 0 && (
                <Badge
                  className={`ml-auto bg-destructive text-destructive-foreground text-xs px-2 py-0.5 ${
                    item.label === "Chat" ? "animate-pulse shadow-lg shadow-destructive/50" : ""
                  }`}
                >
                  {item.badge}
                </Badge>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="p-3 border-t border-sidebar-border">
          <div className="flex items-center gap-3 px-3 py-2">
            <Avatar className="w-8 h-8">
              <AvatarImage src={profile?.profile_picture_url || undefined} />
              <AvatarFallback className="gradient-primary text-primary-foreground text-sm font-bold">
                {user.name.charAt(0)}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-sidebar-foreground truncate">{user.name}</p>
              <p className="text-xs text-sidebar-foreground/50">{ROLE_LABELS[user.role]}</p>
            </div>
            {!hideLogout && (
              <div className="flex flex-col gap-1">
                <button onClick={logout} className="text-sidebar-foreground/50 hover:text-sidebar-foreground" title="Logout">
                  <LogOut className="w-4 h-4" />
                </button>
                <button onClick={forceLogout} className="text-destructive/50 hover:text-destructive" title="Force Logout (clears all data)">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-card/80 backdrop-blur-sm border-b border-border px-4 py-3 flex items-center gap-3">
          <button onClick={() => setSidebarOpen(true)} className="lg:hidden text-foreground">
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex-1" />
          <AttendanceClockButton />
          <NetworkStatusBadge />
          <NotificationPanel />
        </header>
        <OrderActionBanner />
        <main className="flex-1 p-4 lg:p-6 overflow-y-auto">
          {children}
        </main>
      </div>
      <DiscountCalculator />
      <FieldAgentGpsGuard />
      <JarvisFloatingButton />
      <MorningBriefing />
      <QueueAlerts />
      {user.role === "admin" && <AdminDaySummaryPopup />}
    </div>
  );
};

export default AppLayout;
