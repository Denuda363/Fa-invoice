import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence, MotionConfig } from "motion/react";
import { useAppStore } from "./store";
import { ViewState, Invoice, AppFeatureKey } from "./types";
import { Dashboard } from "./components/Dashboard";
import { InvoiceHistory } from "./components/InvoiceHistory";
import { BulkInputFaktur } from "./components/BulkInputFaktur";
import { Reports } from "./components/Reports";
import { Customers } from "./components/Customers";
import { InactiveCustomers } from "./components/InactiveCustomers";
import { Settings } from "./components/Settings";
import { PaymentModal } from "./components/PaymentModal";
import { PaymentHistoryModal } from "./components/PaymentHistoryModal";
import { PaymentHistory } from "./components/PaymentHistory";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { CompanyLogo } from "./components/CompanyLogo";
import { LiveClockWidget } from "./components/LiveClockWidget";
import { AppLockScreen, FeatureLockedView } from "./components/AppLockScreen";
import { AppLoginScreen } from "./components/AppLoginScreen";
import { ErrorBoundary } from "./components/ErrorBoundary";
import {
  LicenseHeaderPill,
  LicenseSidebarWidget,
  UserLicenseModal,
} from "./components/LicenseStatusBanner";
import { DeveloperPinModal } from "./components/DeveloperPinModal";
import { DeveloperModeModal } from "./components/DeveloperModeModal";
import { ActivityLogView } from "./components/ActivityLogView";
import { PermissionDeniedModal } from "./components/PermissionDeniedModal";
import {
  PageTransitionStage,
  RouteProgressSweep,
} from "./components/PageTransitionStage";
import {
  NotificationBellButton,
  NotificationToastStack,
  NotificationDrawer,
} from "./components/NotificationCenter";
import { NavbarProvider, useNavbar } from "./context/NavbarContext";
import { ClockProvider, useClock } from "./context/ClockContext";
import { NotificationProvider, useNotifications } from "./context/NotificationContext";
import { DatabaseProviderComponent } from "./context/DatabaseContext";
import { LicenseProvider, useLicense } from "./context/LicenseContext";
import { AuthProvider, formatIdleTimeoutDuration, useAuth } from "./context/AuthContext";
import { useFeatureAccess } from "./hooks/useFeatureAccess";
import {
  LayoutDashboard,
  FilePlus,
  Files,
  PieChart,
  Menu,
  X,
  Users,
  UserX,
  Settings as SettingsIcon,
  Receipt,
  PanelLeftClose,
  PanelLeftOpen,
  Layout,
  Lock,
  LogOut,
  Activity,
  Timer,
} from "lucide-react";
import { cn } from "./utils";
import { setErrorLoggerActor, setErrorLoggerView } from "./utils/errorLogger";
import { logActivity } from "./utils/activityLogger";
import { ActivityLogCategory } from "./types";

const VIEW_ACTIVITY_META: Record<
  ViewState,
  { label: string; category: ActivityLogCategory }
> = {
  DASHBOARD: { label: "Dashboard", category: "REPORT" },
  BULK_INPUT_INVOICE: { label: "Input Faktur", category: "INVOICE" },
  INVOICE_HISTORY: { label: "Riwayat Faktur", category: "INVOICE" },
  PAYMENT_HISTORY: { label: "Riwayat Pembayaran", category: "PAYMENT" },
  CUSTOMERS: { label: "Data Konsumen", category: "CUSTOMER" },
  INACTIVE_CUSTOMERS: { label: "Konsumen Pasif", category: "CUSTOMER" },
  REPORTS: { label: "Laporan Jatuh Tempo", category: "REPORT" },
  ACTIVITY_LOG: { label: "Log Aktivitas", category: "SETTINGS" },
  SETTINGS: { label: "Pengaturan", category: "SETTINGS" },
};

function AppContent() {
  const { notifyTransaction } = useNotifications();
  const store = useAppStore(notifyTransaction);
  const { settings, activeTheme, activeFont, toggleMinimized, setLayout } = useNavbar();
  const { clockSettings } = useClock();
  const {
    isFullyLocked,
    openDeveloperGate,
  } = useLicense();
  const {
    isAuthLoading,
    isLoginRequired,
    isSuperuser,
    currentUser,
    shouldShowLoginScreen,
    idleTimeoutSeconds,
    idleWarningSeconds,
    resetIdleTimer,
    logout,
  } = useAuth();
  const { isBlocked, getBlockReason } = useFeatureAccess();
  const clockLocked = isBlocked("SETTINGS_CLOCK");
  const notificationsLocked = isBlocked("UTILITY_NOTIFICATIONS");
  const pwaLocked = isBlocked("UTILITY_PWA_INSTALL");
  const [view, setView] = useState<ViewState>("DASHBOARD");
  const [paymentInvoice, setPaymentInvoice] = useState<Invoice | null>(null);
  const [historyInvoice, setHistoryInvoice] = useState<Invoice | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const isFirstViewMount = useRef(true);
  const lastLoggedViewRef = useRef<ViewState | null>(null);
  const footerTapCountRef = useRef(0);
  const footerLastTapRef = useRef(0);

  const handleHiddenFooterTap = () => {
    const now = Date.now();
    if (now - footerLastTapRef.current > 2000) {
      footerTapCountRef.current = 0;
    }
    footerLastTapRef.current = now;
    footerTapCountRef.current += 1;
    if (footerTapCountRef.current >= 5) {
      footerTapCountRef.current = 0;
      openDeveloperGate();
    }
  };

  // Discreet keyboard shortcut (Ctrl+Shift+D / Cmd+Shift+D) for hidden Developer Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        openDeveloperGate();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openDeveloperGate]);

  useEffect(() => {
    const onNavigate = (e: Event) => {
      const target = (e as CustomEvent<ViewState>).detail;
      if (target) setView(target);
    };
    window.addEventListener("af_faktur_navigate_view", onNavigate);
    return () => window.removeEventListener("af_faktur_navigate_view", onNavigate);
  }, []);

  const companyName = store.companyProfile?.name || "AF Faktur";
  const companyTagline = store.companyProfile?.tagline || "Manajemen Faktur";
  const companyIcon = store.companyProfile?.iconUrl || "";

  // Smooth scroll back to top when switching views and track view context for error & activity logs
  useEffect(() => {
    setErrorLoggerView(view);
    if (isFirstViewMount.current) {
      isFirstViewMount.current = false;
      lastLoggedViewRef.current = view;
      return;
    }
    mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (
      !isAuthLoading &&
      !isFullyLocked &&
      !shouldShowLoginScreen &&
      lastLoggedViewRef.current !== view
    ) {
      const prev = lastLoggedViewRef.current;
      lastLoggedViewRef.current = view;
      const meta = VIEW_ACTIVITY_META[view];
      const prevLabel = prev ? VIEW_ACTIVITY_META[prev]?.label || prev : "-";
      void logActivity({
        category: meta.category,
        action: "NAVIGATE_VIEW",
        title: `Membuka Menu ${meta.label}`,
        description: `Berpindah halaman dari ${prevLabel} ke ${meta.label}.`,
        targetId: view,
      });
    }
  }, [view, isAuthLoading, isFullyLocked, shouldShowLoginScreen]);

  useEffect(() => {
    if (currentUser) {
      setErrorLoggerActor(currentUser.username, currentUser.role);
    } else {
      setErrorLoggerActor("Pengguna (Tanpa Login)", "guest");
    }
  }, [currentUser]);

  // Dynamically sync browser title & favicon with Company Profile & uploaded icon
  useEffect(() => {
    document.title = `${companyName} — ${companyTagline}`;
    const iconHref = companyIcon.trim() || "/icon.jpg";

    const favicon = document.querySelector("link[rel='icon']") as HTMLLinkElement | null;
    if (favicon) favicon.href = iconHref;

    const appleIcon = document.querySelector("link[rel='apple-touch-icon']") as HTMLLinkElement | null;
    if (appleIcon) appleIcon.href = iconHref;
  }, [companyName, companyTagline, companyIcon]);

  useEffect(() => {
    if (view === "ACTIVITY_LOG" && !isSuperuser) {
      setView("DASHBOARD");
    }
  }, [view, isSuperuser]);

  const navigation: {
    name: string;
    id: ViewState;
    icon: React.ComponentType<{ size?: number; className?: string }>;
    featureKey?: AppFeatureKey;
  }[] = [
    { name: "Dashboard", id: "DASHBOARD", icon: LayoutDashboard, featureKey: "DASHBOARD" },
    { name: "Input Faktur", id: "BULK_INPUT_INVOICE", icon: FilePlus, featureKey: "BULK_INPUT_INVOICE" },
    { name: "Riwayat Faktur", id: "INVOICE_HISTORY", icon: Files, featureKey: "INVOICE_HISTORY" },
    { name: "Riwayat Pembayaran", id: "PAYMENT_HISTORY", icon: Receipt, featureKey: "PAYMENT_HISTORY" },
    { name: "Data Konsumen", id: "CUSTOMERS", icon: Users, featureKey: "CUSTOMERS" },
    { name: "Konsumen Pasif", id: "INACTIVE_CUSTOMERS", icon: UserX, featureKey: "CUSTOMERS" },
    { name: "Laporan Jatuh Tempo", id: "REPORTS", icon: PieChart, featureKey: "REPORTS" },
    ...(isSuperuser
      ? [{ name: "Log Aktivitas", id: "ACTIVITY_LOG" as ViewState, icon: Activity }]
      : []),
    { name: "Pengaturan", id: "SETTINGS", icon: SettingsIcon },
  ];

  const currentNav = navigation.find((n) => n.id === view);
  const currentTitle = currentNav?.name || companyName;
  const isTopbarMode = settings.layout === "topbar";

  if (isFullyLocked) {
    return (
      <>
        <AppLockScreen companyName={companyName} companyIcon={companyIcon} />
        <DeveloperPinModal />
        <DeveloperModeModal />
      </>
    );
  }

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-6 gap-3">
        <CompanyLogo
          iconUrl={companyIcon}
          companyName={companyName}
          className="w-12 h-12 rounded-2xl shadow-sm"
          alt={companyName}
        />
        <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-500">Memuat aplikasi...</p>
      </div>
    );
  }

  if (shouldShowLoginScreen) {
    return (
      <>
        <AppLoginScreen
          companyName={companyName}
          companyTagline={companyTagline}
          companyIcon={companyIcon}
        />
        <DeveloperPinModal />
        <DeveloperModeModal />
      </>
    );
  }

  return (
    <div
      data-theme={activeTheme.id}
      className={cn(
        "app-3d-shell min-h-screen text-gray-900 flex font-sans pb-24 md:pb-0 transition-colors duration-300",
        activeTheme.appBg,
        isTopbarMode ? "flex-col" : "flex-col md:flex-row"
      )}
    >
      {/* Mobile Sidebar Backdrop (Drawer) */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-gray-900/50 backdrop-blur-xs md:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Mobile Top Header (3D Theme Matched) */}
      <header
        className={cn(
          "md:hidden sticky top-0 z-20 flex items-center justify-between gap-3 px-4 py-2.5 min-h-[3.5rem] border-b transition-all",
          activeTheme.headerBg,
          activeTheme.headerBorder
        )}
      >
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <CompanyLogo
            iconUrl={companyIcon}
            companyName={companyName}
            className="w-8 h-8 rounded-lg shrink-0"
            alt={companyName}
          />
          <div className="min-w-0 flex-1">
            <h1 className={cn("text-sm font-extrabold leading-snug break-words whitespace-normal", activeTheme.textLogo)}>
              {companyName}
            </h1>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={view}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className={cn("text-[10px] font-medium leading-tight break-words whitespace-normal mt-0.5", activeTheme.textSub)}
              >
                {currentTitle}
              </motion.p>
            </AnimatePresence>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <LicenseHeaderPill />
          {!notificationsLocked && <NotificationBellButton />}
          {isLoginRequired && (
            <button
              type="button"
              onClick={logout}
              className={cn("p-2 rounded-xl transition-all shrink-0 text-rose-500", activeTheme.toggleBtnHover)}
              title={
                currentUser
                  ? `Keluar / Kunci Sesi (${currentUser.username})`
                  : "Keluar / Kunci Sesi"
              }
              aria-label="Keluar Sesi"
            >
              <LogOut size={18} />
            </button>
          )}
          <button
            onClick={() => setIsSidebarOpen(true)}
            className={cn("p-2 rounded-xl transition-all shrink-0", activeTheme.toggleBtnHover)}
            aria-label="Buka Menu"
          >
            <Menu size={22} />
          </button>
        </div>
      </header>

      {/* DESKTOP TOPBAR LAYOUT (3D Topbar Mode) */}
      {isTopbarMode && (
        <header
          className={cn(
            "hidden md:flex sticky top-0 z-40 items-center justify-between gap-4 px-5 lg:px-6 py-2.5 border-b transition-all",
            activeTheme.headerBg,
            activeTheme.headerBorder
          )}
        >
          <div className="flex items-center gap-4 lg:gap-6 flex-1 min-w-0">
            <div
              className="flex items-center gap-3 cursor-pointer shrink-0 max-w-[260px] xl:max-w-[340px]"
              onClick={() => setView("DASHBOARD")}
            >
              <CompanyLogo
                iconUrl={companyIcon}
                companyName={companyName}
                className="w-9 h-9 rounded-xl shrink-0"
                alt={companyName}
              />
              <div className="min-w-0">
                <h1 className={cn("font-extrabold text-sm leading-snug tracking-tight break-words whitespace-normal", activeTheme.textLogo)}>
                  {companyName}
                </h1>
                <p className={cn("text-[10px] font-medium leading-tight break-words whitespace-normal mt-0.5", activeTheme.textSub)}>
                  {companyTagline}
                </p>
              </div>
            </div>

            {/* Horizontal 3D Nav Links */}
            <nav className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto py-0.5">
              {navigation.map((item) => {
                const isActive = view === item.id;
                const locked = item.featureKey ? isBlocked(item.featureKey) : false;
                return (
                  <button
                    key={item.id}
                    onClick={() => setView(item.id)}
                    className={cn(
                      "flex items-center gap-2 px-3 py-2 text-xs font-semibold transition-all duration-200 whitespace-nowrap shrink-0",
                      settings.buttonShape,
                      isActive ? activeTheme.navItemActive : activeTheme.navItemInactive,
                      locked && "opacity-75"
                    )}
                  >
                    <item.icon
                      size={15}
                      className={cn(
                        "shrink-0",
                        isActive ? activeTheme.navIconActive : activeTheme.navIconInactive
                      )}
                    />
                    <span>{item.name}</span>
                    {locked && <Lock size={11} className="text-amber-500 shrink-0" />}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LicenseHeaderPill />
            <button
              onClick={() => setLayout("sidebar")}
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-all whitespace-nowrap",
                activeTheme.toggleBtnHover,
                activeTheme.sidebarBorder
              )}
              title="Kembalikan ke mode Sidebar Kiri"
            >
              <Layout size={14} />
              <span>Ganti Sidebar</span>
            </button>
            {!pwaLocked && <PWAInstallButton />}
            {!notificationsLocked && <NotificationBellButton />}
            {isLoginRequired && (
              <button
                type="button"
                onClick={logout}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-all whitespace-nowrap text-rose-600",
                  activeTheme.toggleBtnHover,
                  activeTheme.sidebarBorder
                )}
                title={
                  currentUser
                    ? `Masuk sebagai ${currentUser.username} — Keluar / Kunci Sesi`
                    : "Keluar / Kunci Sesi Login"
                }
              >
                <LogOut size={14} />
                <span>Keluar</span>
              </button>
            )}
          </div>
        </header>
      )}

      {/* DESKTOP 3D SIDEBAR & MOBILE SLIDING DRAWER */}
      {(!isTopbarMode || isSidebarOpen) && (
        <aside
          className={cn(
            "fixed inset-y-0 left-0 z-50 transform border-r flex flex-col transition-all duration-300 ease-in-out md:sticky md:top-0 md:h-screen md:self-start md:shrink-0 md:translate-x-0",
            isSidebarOpen ? "translate-x-0 w-72" : "-translate-x-full",
            isTopbarMode ? "md:hidden" : "",
            !isTopbarMode && (settings.isMinimized ? "md:w-20" : "md:w-72"),
            activeTheme.sidebarBg,
            activeTheme.sidebarBorder
          )}
        >
          {/* Sidebar Brand Header */}
          <div
            className={cn(
              "min-h-16 flex border-b transition-colors",
              activeTheme.sidebarBorder,
              settings.isMinimized && !isSidebarOpen
                ? "flex-col items-center justify-center gap-2 py-3 px-2"
                : "items-start justify-between gap-2.5 py-3 px-4"
            )}
          >
            <div
              className={cn(
                "flex items-center min-w-0",
                settings.isMinimized && !isSidebarOpen ? "justify-center" : "gap-3 flex-1"
              )}
            >
              <div
                className="relative group hidden md:flex shrink-0"
                title={settings.isMinimized && !isSidebarOpen ? `${companyName} — ${companyTagline}` : undefined}
              >
                <CompanyLogo
                  iconUrl={companyIcon}
                  companyName={companyName}
                  className="w-9 h-9 rounded-xl shrink-0"
                  alt={companyName}
                />
                {settings.isMinimized && !isSidebarOpen && (
                  <div className="hidden group-hover:md:block absolute left-full top-1/2 -translate-y-1/2 ml-3 px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-bold whitespace-nowrap shadow-xl z-50 pointer-events-none border border-gray-700">
                    {companyName}
                  </div>
                )}
              </div>
              {(!settings.isMinimized || isSidebarOpen) && (
                <div className="hidden md:block flex-1 min-w-0">
                  <h1 className={cn("font-extrabold text-sm leading-snug tracking-tight break-words whitespace-normal", activeTheme.textLogo)}>
                    {companyName}
                  </h1>
                  <p className={cn("text-[10px] font-medium leading-tight break-words whitespace-normal mt-0.5", activeTheme.textSub)}>
                    {companyTagline}
                  </p>
                </div>
              )}
              <div className="flex items-center gap-2.5 md:hidden flex-1 min-w-0">
                <CompanyLogo
                  iconUrl={companyIcon}
                  companyName={companyName}
                  className="w-8 h-8 rounded-lg shrink-0"
                  alt={companyName}
                />
                <div className="min-w-0 flex-1">
                  <h1 className={cn("font-bold text-sm leading-snug break-words whitespace-normal", activeTheme.textLogo)}>
                    {companyName}
                  </h1>
                  <p className={cn("text-[10px] font-medium leading-tight break-words whitespace-normal mt-0.5", activeTheme.textSub)}>
                    {companyTagline}
                  </p>
                </div>
              </div>
            </div>

            {/* Quick Minimize / Expand Toggle Button for Desktop */}
            <button
              onClick={toggleMinimized}
              className={cn(
                "hidden md:flex items-center justify-center p-2 rounded-lg transition-all shrink-0",
                !(settings.isMinimized && !isSidebarOpen) && "mt-0.5",
                activeTheme.toggleBtnHover
              )}
              title={settings.isMinimized ? "Perbesar Navbar (Expand)" : "Kecilkan Navbar (Minimize)"}
              aria-label={settings.isMinimized ? "Perbesar Navbar" : "Kecilkan Navbar"}
            >
              {settings.isMinimized ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>

            {/* Close button for Mobile sliding drawer */}
            <button
              onClick={() => setIsSidebarOpen(false)}
              className="md:hidden rounded-lg p-2 text-gray-400 hover:text-gray-100 hover:bg-white/10 shrink-0"
              aria-label="Tutup Menu"
            >
              <X size={20} />
            </button>
          </div>

          {/* 3D Navigation Links */}
          <nav className="flex-1 p-3 space-y-2 overflow-y-auto overflow-x-hidden">
            {navigation.map((item) => {
              const isActive = view === item.id;
              const isMinimizedDesktop = settings.isMinimized && !isSidebarOpen;
              const locked = item.featureKey ? isBlocked(item.featureKey) : false;

              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setView(item.id);
                    setIsSidebarOpen(false);
                  }}
                  title={isMinimizedDesktop ? item.name : undefined}
                  className={cn(
                    "w-full flex items-center transition-all duration-200 group relative",
                    settings.buttonShape,
                    isMinimizedDesktop
                      ? "justify-center p-3"
                      : "gap-3 px-3.5 py-2.5 text-sm font-semibold",
                    isActive ? activeTheme.navItemActive : activeTheme.navItemInactive,
                    locked && "opacity-80"
                  )}
                >
                  <item.icon
                    size={isMinimizedDesktop ? 20 : 18}
                    className={cn(
                      "shrink-0 transition-transform group-hover:scale-105",
                      isActive ? activeTheme.navIconActive : activeTheme.navIconInactive
                    )}
                  />
                  {(!settings.isMinimized || isSidebarOpen) && (
                    <span className="truncate text-left flex-1">{item.name}</span>
                  )}
                  {locked && (!settings.isMinimized || isSidebarOpen) && (
                    <Lock size={13} className="text-amber-500 shrink-0" />
                  )}

                  {/* Floating Hover Tooltip when Minimized on Desktop */}
                  {isMinimizedDesktop && (
                    <div className="hidden group-hover:md:flex absolute left-full ml-3 px-2.5 py-1.5 rounded-lg bg-gray-900 text-white text-xs font-semibold whitespace-nowrap shadow-xl z-50 pointer-events-none items-center gap-1.5 border border-gray-700">
                      <span>{item.name}</span>
                      {locked && <Lock size={11} className="text-amber-400" />}
                    </div>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Sidebar Footer */}
          <div className={cn("p-3 border-t transition-colors", activeTheme.sidebarBorder)}>
            {!settings.isMinimized || isSidebarOpen ? (
              <div className="space-y-2">
                <LicenseSidebarWidget />
                {!pwaLocked && <PWAInstallButton />}
                <div className="hidden md:flex items-center justify-between px-1 text-[10px] text-gray-400">
                  <span className="truncate">
                    {activeTheme.name} · {activeFont.name}
                  </span>
                  <button
                    onClick={() => setView("SETTINGS")}
                    className="hover:underline text-blue-500 font-semibold shrink-0 ml-1"
                  >
                    Ubah Gaya
                  </button>
                </div>
                <div
                  onClick={handleHiddenFooterTap}
                  className="px-1 text-[10px] text-gray-400/80 flex items-center justify-between border-t border-gray-200/40 pt-1.5 select-none cursor-default"
                >
                  <span>© 2026 Denuda</span>
                  <span className="font-medium text-gray-500">v2.5 Pro</span>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <LicenseSidebarWidget minimized />
                <button
                  onClick={toggleMinimized}
                  className={cn(
                    "w-full flex items-center justify-center p-2 rounded-lg transition-colors",
                    activeTheme.toggleBtnHover
                  )}
                  title="Perbesar Navbar (Expand)"
                  aria-label="Perbesar Navbar"
                >
                  <PanelLeftOpen size={18} />
                </button>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Main Content Area (Automatically Expands when Sidebar is Minimized) */}
      <main ref={mainRef} className="flex-1 w-full min-w-0 md:pb-6 transition-all relative">
        <RouteProgressSweep view={view} />
        {/* Desktop Top Utility Header for Sidebar Mode (Brand when minimized + Top-Right Notification Bell) */}
        {!isTopbarMode && (
          <header
            className={cn(
              "hidden md:flex sticky top-0 z-30 items-center justify-between gap-4 px-6 lg:px-8 py-2.5 border-b transition-colors",
              activeTheme.headerBg,
              activeTheme.headerBorder
            )}
          >
            {settings.isMinimized ? (
              <div className="flex items-center gap-3 min-w-0">
                <CompanyLogo
                  iconUrl={companyIcon}
                  companyName={companyName}
                  className="w-8 h-8 rounded-lg shrink-0"
                  alt={companyName}
                />
                <div className="min-w-0">
                  <p className={cn("font-extrabold text-sm leading-snug break-words whitespace-normal", activeTheme.textLogo)}>
                    {companyName}
                  </p>
                  <p className={cn("text-[11px] font-medium leading-tight break-words whitespace-normal", activeTheme.textSub)}>
                    {companyTagline}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleMinimized}
                  className={cn(
                    "ml-2 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-all shrink-0 whitespace-nowrap",
                    activeTheme.toggleBtnHover,
                    activeTheme.sidebarBorder
                  )}
                  title="Tampilkan Navbar Penuh"
                >
                  <PanelLeftOpen size={14} />
                  <span>Tampilkan Menu</span>
                </button>
              </div>
            ) : (
              <div className="min-w-0 flex items-center gap-2.5">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={view}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className={cn("font-extrabold text-sm tracking-tight inline-block", activeTheme.textLogo)}
                  >
                    {currentTitle}
                  </motion.span>
                </AnimatePresence>
                <span aria-hidden="true" className={cn("text-xs opacity-50", activeTheme.textSub)}>
                  ·
                </span>
                <span className={cn("text-xs font-medium truncate", activeTheme.textSub)}>
                  {companyName}
                </span>
              </div>
            )}

            <div className="flex items-center gap-2.5 shrink-0 ml-auto">
              <LicenseHeaderPill />
              {!notificationsLocked && <NotificationBellButton />}
              {isLoginRequired && (
                <button
                  type="button"
                  onClick={logout}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-all whitespace-nowrap text-rose-600",
                    activeTheme.toggleBtnHover,
                    activeTheme.sidebarBorder
                  )}
                  title={
                    currentUser
                      ? `Masuk sebagai ${currentUser.username} — Keluar / Kunci Sesi`
                      : "Keluar / Kunci Sesi Login"
                  }
                >
                  <LogOut size={14} />
                  <span>Keluar</span>
                </button>
              )}
            </div>
          </header>
        )}

        <div className="w-full max-w-7xl mx-auto px-3 sm:px-5 md:px-6 lg:px-8 py-3 sm:py-5 md:py-6">
          {clockSettings.showClock && !clockLocked && (
            <LiveClockWidget className="mb-4 sm:mb-5" />
          )}

          <PageTransitionStage view={view}>
            {view === "DASHBOARD" && (
              isBlocked("DASHBOARD") ? (
                <FeatureLockedView
                  featureName="Dashboard Ringkasan"
                  reason={getBlockReason("DASHBOARD") || "license"}
                />
              ) : (
                <Dashboard invoices={store.invoices} />
              )
            )}

            {view === "INVOICE_HISTORY" && (
              isBlocked("INVOICE_HISTORY") ? (
                <FeatureLockedView
                  featureName="Riwayat Faktur"
                  reason={getBlockReason("INVOICE_HISTORY") || "license"}
                />
              ) : (
                <InvoiceHistory
                  invoices={store.invoices}
                  customers={store.customers}
                  onDelete={store.deleteInvoice}
                  onViewHistory={(invoice) => {
                    setHistoryInvoice(invoice);
                    void logActivity({
                      category: "PAYMENT",
                      action: "VIEW_PAYMENT_HISTORY_MODAL",
                      title: `Membuka Riwayat Pembayaran ${invoice.invoiceNumber}`,
                      description: `Melihat daftar cicilan/pembayaran untuk konsumen ${invoice.customerName}.`,
                      targetId: invoice.id,
                    });
                  }}
                  onEdit={store.editInvoice}
                />
              )
            )}

            {view === "BULK_INPUT_INVOICE" && (
              isBlocked("BULK_INPUT_INVOICE") ? (
                <FeatureLockedView
                  featureName="Input Faktur Baru"
                  reason={getBlockReason("BULK_INPUT_INVOICE") || "license"}
                />
              ) : (
                <BulkInputFaktur
                  customers={store.customers}
                  existingInvoiceNumbers={store.invoices.map((i) => i.invoiceNumber.toLowerCase())}
                  onSave={(invoices) => {
                    store.addInvoices(invoices);
                    setView("DASHBOARD");
                  }}
                  onCancel={() => setView("DASHBOARD")}
                />
              )
            )}

            {view === "CUSTOMERS" && (
              isBlocked("CUSTOMERS") ? (
                <FeatureLockedView
                  featureName="Data Konsumen"
                  reason={getBlockReason("CUSTOMERS") || "license"}
                />
              ) : (
                <Customers
                  customers={store.customers}
                  invoices={store.invoices}
                  onAdd={store.addCustomer}
                  onAddBulk={store.addCustomers}
                  onUpdate={store.updateCustomer}
                  onDelete={store.deleteCustomer}
                  onSyncFromInvoices={store.syncCustomersFromInvoices}
                />
              )
            )}

            {view === "INACTIVE_CUSTOMERS" && (
              isBlocked("CUSTOMERS") ? (
                <FeatureLockedView
                  featureName="Konsumen Pasif (Lama Tidak Order)"
                  reason={getBlockReason("CUSTOMERS") || "license"}
                />
              ) : (
                <InactiveCustomers
                  customers={store.customers}
                  companyProfile={store.companyProfile}
                />
              )
            )}

            {view === "PAYMENT_HISTORY" && (
              isBlocked("PAYMENT_HISTORY") ? (
                <FeatureLockedView
                  featureName="Riwayat Pembayaran"
                  reason={getBlockReason("PAYMENT_HISTORY") || "license"}
                />
              ) : (
                <PaymentHistory
                  invoices={store.invoices}
                  onEditPayment={store.editPayment}
                  onDeletePayment={store.deletePayment}
                />
              )
            )}

            {view === "REPORTS" && (
              isBlocked("REPORTS") ? (
                <FeatureLockedView
                  featureName="Laporan Jatuh Tempo"
                  reason={getBlockReason("REPORTS") || "license"}
                />
              ) : (
                <Reports
                  invoices={store.invoices}
                  customers={store.customers}
                  companyProfile={store.companyProfile}
                  onPayFaktur={(invoice) => {
                    setPaymentInvoice(invoice);
                    void logActivity({
                      category: "PAYMENT",
                      action: "OPEN_PAYMENT_MODAL",
                      title: `Membuka Form Pembayaran ${invoice.invoiceNumber}`,
                      description: `Membuka jendela input pembayaran untuk konsumen ${invoice.customerName}.`,
                      targetId: invoice.id,
                    });
                  }}
                  onBulkPay={(payments) => store.addBulkPayments(payments)}
                />
              )
            )}

            {view === "ACTIVITY_LOG" && <ActivityLogView />}

            {view === "SETTINGS" && (
              <Settings
                companyProfile={store.companyProfile}
                onUpdateCompanyProfile={store.updateCompanyProfile}
                onResetCompanyProfile={store.resetCompanyProfile}
                onRestore={store.restoreData}
                getBackupData={store.getBackupData}
                resetData={store.resetData}
                resetDueDates={store.resetDueDates}
                onOpenActivityLog={() => setView("ACTIVITY_LOG")}
              />
            )}
          </PageTransitionStage>
        </div>
      </main>

      {/* Modals */}
      {paymentInvoice && (
        <PaymentModal
          invoice={store.invoices.find((i) => i.id === paymentInvoice.id) || null}
          onClose={() => setPaymentInvoice(null)}
          onSave={store.addPayment}
        />
      )}

      {historyInvoice && (
        <PaymentHistoryModal
          invoice={store.invoices.find((i) => i.id === historyInvoice.id) || null}
          onClose={() => setHistoryInvoice(null)}
          onEditPayment={store.editPayment}
          onDeletePayment={store.deletePayment}
        />
      )}

      {/* Mobile Bottom Navigation (3D Theme Matched) */}
      <nav
        className={cn(
          "md:hidden fixed bottom-0 left-0 right-0 border-t flex justify-around items-center h-16 z-30 px-1 transition-colors",
          activeTheme.mobileBottomBg,
          activeTheme.mobileBottomBorder
        )}
      >
        {[
          { id: "DASHBOARD" as ViewState, icon: LayoutDashboard, label: "Home" },
          { id: "BULK_INPUT_INVOICE" as ViewState, icon: FilePlus, label: "Input" },
          { id: "INVOICE_HISTORY" as ViewState, icon: Files, label: "Faktur" },
          { id: "REPORTS" as ViewState, icon: PieChart, label: "Laporan" },
        ].map((item) => {
          const isActive = view === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setView(item.id);
                setIsSidebarOpen(false);
              }}
              className={cn(
                "flex flex-col items-center justify-center w-full h-full py-1 transition-all relative",
                isActive ? activeTheme.mobileActiveText : activeTheme.mobileInactiveText
              )}
            >
              <item.icon size={20} className={isActive ? "stroke-[2.5]" : "stroke-[1.8]"} />
              <span className="text-[10px] mt-0.5">{item.label}</span>
              {isActive && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className={cn(
                    "absolute bottom-1 w-6 h-1 rounded-full",
                    activeTheme.mobileActiveIndicator
                  )}
                />
              )}
            </button>
          );
        })}
        <button
          onClick={() => setIsSidebarOpen(!isSidebarOpen)}
          className={cn(
            "flex flex-col items-center justify-center w-full h-full py-1 transition-all relative",
            isSidebarOpen ? activeTheme.mobileActiveText : activeTheme.mobileInactiveText
          )}
        >
          <Menu size={20} className={isSidebarOpen ? "stroke-[2.5]" : "stroke-[1.8]"} />
          <span className="text-[10px] mt-0.5">Menu</span>
          {isSidebarOpen && (
            <span
              className={cn(
                "absolute bottom-1 w-6 h-1 rounded-full",
                activeTheme.mobileActiveIndicator
              )}
            />
          )}
        </button>
      </nav>

      {/* Live 3D Floating Transaction Notifications & Slide-over Notification Center */}
      {!notificationsLocked && (
        <>
          <NotificationToastStack />
          <NotificationDrawer
            companyName={companyName}
            companyIcon={companyIcon}
            onNavigate={(target) => setView(target)}
          />
        </>
      )}

      {/* Idle Timeout Pre-Lock Countdown Banner */}
      {isLoginRequired && idleWarningSeconds !== null && idleWarningSeconds > 0 && (
        <div className="fixed bottom-20 md:bottom-5 right-4 left-4 md:left-auto md:w-96 z-50 rounded-2xl border border-amber-300 bg-amber-50/95 backdrop-blur-md shadow-2xl p-4 space-y-2.5">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 animate-pulse">
              <Timer size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-amber-950">
                Aplikasi akan terkunci dalam {idleWarningSeconds} detik
              </p>
              <p className="text-[11px] text-amber-900/90 mt-0.5 leading-snug">
                Tidak ada aktivitas terdeteksi menjelang batas timeout {formatIdleTimeoutDuration(idleTimeoutSeconds, true)}.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={logout}
              className="px-3 py-1.5 rounded-xl border border-amber-300 bg-white hover:bg-amber-100 text-[11px] font-bold text-amber-900 transition-colors"
            >
              Kunci Sekarang
            </button>
            <button
              type="button"
              onClick={resetIdleTimer}
              className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-[11px] font-bold text-white shadow-xs transition-colors"
            >
              Tetap Masuk
            </button>
          </div>
        </div>
      )}

      {/* Licensing, Permission & Hidden Developer Gate Modals */}
      <PermissionDeniedModal />
      <UserLicenseModal />
      <DeveloperPinModal />
      <DeveloperModeModal />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <DatabaseProviderComponent>
        <LicenseProvider>
          <AuthProvider>
            <NavbarProvider>
              <ClockProvider>
                <NotificationProvider>
                  <ErrorBoundary>
                    <AppContent />
                  </ErrorBoundary>
                </NotificationProvider>
              </ClockProvider>
            </NavbarProvider>
          </AuthProvider>
        </LicenseProvider>
      </DatabaseProviderComponent>
    </MotionConfig>
  );
}
