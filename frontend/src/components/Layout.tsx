import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Bot,
  FileSpreadsheet,
  Film,
  Globe,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Send,
  Settings,
  Share2,
  Sparkles,
  SquarePen,
  X,
} from "lucide-react";
import { apiFetch } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type { ChartSpec, ChatAskResponse, ConnectedAccount } from "../types/api";
import { ChartRenderer } from "./ChartRenderer";
import { ChatMarkdown } from "./ChatMarkdown";
import { PlatformBadge } from "./PlatformIcons";
import { Skeleton } from "./Skeleton";
import { FoundersKeyLogo } from "./FoundersKeyLogo";

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

const mainNav: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/social", label: "Social Media", icon: Share2 },
  { to: "/website", label: "Website (GA4)", icon: Globe },
  { to: "/excel", label: "Excel Hub", icon: FileSpreadsheet },
  { to: "/assistant", label: "AI Assistant", icon: Sparkles },
  { to: "/settings", label: "Settings", icon: Settings },
];

const contentNav = [
  { to: "/social?type=post", typeKey: "post", label: "Post", icon: SquarePen },
  { to: "/social?type=reel", typeKey: "reel", label: "Reels & Videos", icon: Film },
  { to: "/social?type=carousel", typeKey: "carousel", label: "Carousels", icon: Images },
];

interface DrawerMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  chart_spec?: ChartSpec | null;
  isError?: boolean;
}

const DRAWER_STARTERS = [
  "Which platform has the highest engagement rate?",
  "Summarize my top performing content formats",
  "How did website traffic trend this month?",
];

export function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [quickQuestion, setQuickQuestion] = useState("");
  const [drawerSessionId, setDrawerSessionId] = useState<string | null>(null);
  const [drawerMessages, setDrawerMessages] = useState<DrawerMessage[]>([]);

  const mainScrollRef = useRef<HTMLElement>(null);
  const drawerScrollRef = useRef<HTMLDivElement>(null);

  const { data: accounts = [], isLoading: accountsLoading } = useQuery<ConnectedAccount[]>({
    queryKey: ["accounts"],
    queryFn: () => apiFetch<ConnectedAccount[]>("/api/v1/accounts"),
  });

  // Reset main scroll position on route or query-filter change and close mobile drawer.
  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
    setMobileNavOpen(false);
  }, [location.pathname, location.search]);

  // Close overlays on Escape key press.
  useEffect(() => {
    if (!drawerOpen && !mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, mobileNavOpen]);

  // Keep Copilot drawer scrolled to newest turn.
  useEffect(() => {
    if (drawerOpen) {
      drawerScrollRef.current?.scrollTo({
        top: drawerScrollRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [drawerMessages, drawerOpen]);

  const askMutation = useMutation({
    mutationFn: (q: string) =>
      apiFetch<ChatAskResponse>("/api/v1/chat/ask", {
        method: "POST",
        body: JSON.stringify({ question: q, session_id: drawerSessionId }),
      }),
    onSuccess: (res) => {
      setDrawerSessionId(res.session_id);
      setDrawerMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.answer,
          chart_spec: res.chart_spec,
        },
      ]);
    },
    onError: (err: Error) => {
      setDrawerMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: err.message || "Unable to reach AI Copilot right now.",
          isError: true,
        },
      ]);
    },
  });

  const submitQuickQuestion = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || askMutation.isPending) return;
    setDrawerMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", content: trimmed },
    ]);
    setQuickQuestion("");
    askMutation.mutate(trimmed);
  };

  const activeContentType =
    location.pathname === "/social" ? new URLSearchParams(location.search).get("type") : null;

  const initials = (user?.full_name || "Team Member")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const renderSidebarContent = (collapsed: boolean, isMobile = false) => (
    <div className="flex h-full min-h-0 flex-col">
      {/* Brand Header */}
      <div
        className={`flex shrink-0 items-center border-b border-slate-100 px-3.5 py-4 ${
          collapsed ? "justify-center" : "justify-between"
        }`}
      >
        <Link
          to="/"
          className="flex items-center gap-2.5 overflow-hidden"
          title={user?.branding?.brand_name || user?.workspace_name || "Founders Key"}
        >
          {user?.branding?.logo_data_url ? (
            <img
              src={user.branding.logo_data_url}
              alt={user?.branding?.brand_name || "Company Logo"}
              className="h-9 w-9 shrink-0 rounded-xl bg-white object-contain p-0.5 ring-1 ring-slate-200/80 shadow-2xs"
            />
          ) : (
            <FoundersKeyLogo size="md" />
          )}
          {!collapsed && (
            <div className="min-w-0">
              <div className="truncate text-[15px] font-bold tracking-tight text-slate-900">
                {user?.branding?.brand_name || "Founders Key"}
              </div>
              <div className="truncate text-[11px] font-medium text-slate-400">
                {user?.workspace_name || "Turn metrics into moves"}
              </div>
            </div>
          )}
        </Link>

        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          !collapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )
        )}
      </div>

      {collapsed && !isMobile && (
        <div className="flex shrink-0 justify-center border-b border-slate-100 py-2">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Scrollable Sidebar Body (scrollbar hidden) */}
      <div className="no-scrollbar flex-1 min-h-0 space-y-4 overflow-y-auto px-3 py-3">
        {/* Main Navigation */}
        <nav className="space-y-0.5" aria-label="Main navigation">
          {mainNav.map((item) => {
            const Icon = item.icon;
            const isSocialWithContentFilter =
              item.to === "/social" && Boolean(activeContentType);

            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) => {
                  const active = isActive && !isSocialWithContentFilter;
                  return `flex items-center ${
                    collapsed ? "justify-center px-2" : "gap-3 px-3"
                  } rounded-xl py-2 text-[13px] transition ${
                    active
                      ? "bg-[#EEF0FF] font-semibold text-[#5B5CE6]"
                      : "font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`;
                }}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        {/* CONTENT Section */}
        <div>
          {!collapsed ? (
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Content
            </p>
          ) : (
            <div className="mx-2 mb-2 border-t border-slate-100" />
          )}
          <div className="space-y-1">
            {contentNav.map((c) => {
              const Icon = c.icon;
              const isActive = activeContentType === c.typeKey;
              return (
                <Link
                  key={c.to}
                  to={c.to}
                  title={collapsed ? c.label : undefined}
                  className={`flex items-center ${
                    collapsed ? "justify-center px-2" : "gap-3 px-3"
                  } rounded-xl py-2 text-[13px] transition ${
                    isActive
                      ? "bg-[#EEF0FF] font-semibold text-[#5B5CE6]"
                      : "font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{c.label}</span>}
                </Link>
              );
            })}
          </div>
        </div>

        {/* CONNECTED Section */}
        <div>
          {!collapsed ? (
            <div className="mb-2 flex items-center justify-between px-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Connected
              </p>
              <Link
                to="/settings"
                className="text-[10px] font-medium text-[#5B5CE6] hover:underline"
              >
                Manage
              </Link>
            </div>
          ) : (
            <div className="mx-2 mb-2 border-t border-slate-100" />
          )}
          <div className="space-y-1">
            {accountsLoading ? (
              [1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className={`flex items-center ${
                    collapsed ? "justify-center px-2" : "justify-between px-2.5"
                  } py-1.5`}
                >
                  <div className="flex items-center gap-2.5">
                    <Skeleton className="h-6 w-6 rounded-lg" />
                    {!collapsed && <Skeleton className="h-3 w-16" />}
                  </div>
                  {!collapsed && <Skeleton className="h-2.5 w-12" />}
                </div>
              ))
            ) : accounts.length === 0 ? (
              !collapsed && (
                <Link
                  to="/settings"
                  className="block rounded-xl border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-400 hover:border-slate-300 hover:text-slate-600"
                >
                  Connect accounts in Settings
                </Link>
              )
            ) : (
              accounts.map((acc) => {
                const statusColor =
                  acc.status === "connected"
                    ? "bg-emerald-500"
                    : acc.status === "expired"
                    ? "bg-amber-500"
                    : "bg-rose-500";
                return (
                  <Link
                    key={acc.id}
                    to="/settings"
                    title={`${acc.display_name} (${acc.platform}) — ${acc.status}`}
                    className={`flex items-center ${
                      collapsed ? "justify-center px-2" : "justify-between px-2.5"
                    } rounded-xl py-1.5 text-xs transition hover:bg-slate-50`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="relative shrink-0">
                        <PlatformBadge platform={acc.platform} size="sm" />
                        {collapsed && (
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-white ${statusColor}`}
                          />
                        )}
                      </div>
                      {!collapsed && (
                        <span className="truncate font-medium capitalize text-slate-700">
                          {acc.platform === "ga4" ? "GA4 Web" : acc.platform}
                        </span>
                      )}
                    </div>
                    {!collapsed && (
                      <div className="flex items-center gap-1.5 pl-2">
                        <span className="max-w-[76px] truncate text-[11px] text-slate-400">
                          {acc.display_name}
                        </span>
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusColor}`} />
                      </div>
                    )}
                  </Link>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Pinned Bottom User Profile */}
      <div className="shrink-0 border-t border-slate-100 px-3 py-3">
        <div
          className={`flex items-center ${
            collapsed ? "flex-col gap-2" : "justify-between gap-2"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              title={user?.full_name || "User"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EEF0FF] text-xs font-bold text-[#5B5CE6]"
            >
              {initials}
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-slate-900">
                  {user?.full_name || "Team Member"}
                </div>
                <div className="truncate text-[11px] capitalize text-slate-400">
                  {user?.role || "member"} · {user?.workspace_name || "Company"}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F5F6FA] text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden h-full shrink-0 border-r border-slate-200/80 bg-white transition-[width] duration-200 md:flex md:flex-col ${
          sidebarCollapsed ? "w-[72px]" : "w-64"
        }`}
      >
        {renderSidebarContent(sidebarCollapsed, false)}
      </aside>

      {/* Mobile Slide-Out Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}

      {/* Right Main Column (Header on mobile + Independently Scrollable Main Viewport) */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link to="/" className="flex items-center gap-2">
              {user?.branding?.logo_data_url ? (
                <img
                  src={user.branding.logo_data_url}
                  alt={user?.branding?.brand_name || "Company Logo"}
                  className="h-7 w-7 shrink-0 rounded-lg bg-white object-contain p-0.5 ring-1 ring-slate-200/80"
                />
              ) : (
                <FoundersKeyLogo size="sm" />
              )}
              <span className="text-sm font-bold text-slate-900">
                {user?.branding?.brand_name || "Founders Key"}
              </span>
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF0FF] px-3 py-1.5 text-xs font-semibold text-[#5B5CE6]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Ask AI
          </button>
        </header>

        <main ref={mainScrollRef} className="min-h-0 flex-1 overflow-y-auto p-4 md:p-7">
          <Outlet context={{ openAiDrawer: () => setDrawerOpen(true) }} />
        </main>
      </div>

      {/* Quick AI Copilot Drawer with Backdrop & Multi-Turn Thread */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/25 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
          />
          <div
            role="dialog"
            aria-label="Quick AI Copilot"
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#5B5CE6]">
                  <Bot className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">AI Analytics Copilot</h3>
                  <p className="text-[11px] text-slate-400">
                    Grounded in your workspace database
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    navigate("/assistant");
                  }}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-[#5B5CE6] hover:bg-[#EEF0FF]"
                >
                  Full view
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close AI Copilot"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div
              ref={drawerScrollRef}
              className="flex-1 min-h-0 space-y-3 overflow-y-auto bg-[#F8F9FC] p-5"
            >
              {drawerMessages.length === 0 ? (
                <div className="space-y-4">
                  <p className="text-xs leading-relaxed text-slate-500">
                    Ask any question about Instagram, Facebook, LinkedIn, YouTube, GA4 traffic, or
                    uploaded Excel spreadsheets.
                  </p>
                  <div className="space-y-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Try asking
                    </p>
                    {DRAWER_STARTERS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => submitQuickQuestion(q)}
                        className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs text-slate-700 transition hover:border-[#5B5CE6] hover:text-[#5B5CE6]"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                drawerMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 ${
                        msg.role === "user"
                          ? "bg-[#5B5CE6] text-xs leading-relaxed text-white"
                          : msg.isError
                          ? "border border-rose-200 bg-rose-50 text-xs leading-relaxed text-rose-700"
                          : "border border-slate-200 bg-white text-slate-800 shadow-2xs"
                      }`}
                    >
                      {msg.role === "user" || msg.isError ? (
                        <div className="whitespace-pre-wrap">{msg.content}</div>
                      ) : (
                        <ChatMarkdown content={msg.content} />
                      )}
                      {msg.chart_spec && (
                        <div className="mt-3">
                          <ChartRenderer spec={msg.chart_spec} height={190} />
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}

              {askMutation.isPending && (
                <div className="flex items-start">
                  <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-500 shadow-2xs">
                    <span className="flex gap-1">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#5B5CE6] [animation-delay:-0.3s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#5B5CE6] [animation-delay:-0.15s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#5B5CE6]" />
                    </span>
                    <span>Analyzing workspace metrics...</span>
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitQuickQuestion(quickQuestion);
              }}
              className="flex shrink-0 gap-2 border-t border-slate-100 bg-white p-4"
            >
              <input
                type="text"
                value={quickQuestion}
                onChange={(e) => setQuickQuestion(e.target.value)}
                placeholder="Ask about your analytics..."
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
              />
              <button
                type="submit"
                disabled={askMutation.isPending || !quickQuestion.trim()}
                aria-label="Send question"
                className="inline-flex items-center justify-center rounded-xl bg-[#5B5CE6] px-3 py-2 text-white transition hover:bg-[#4B4CD6] disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
