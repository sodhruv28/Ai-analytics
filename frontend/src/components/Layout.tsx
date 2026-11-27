import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart2,
  Bot,
  FileSpreadsheet,
  FileText,
  Film,
  Globe,
  Layers,
  LayoutGrid,
  LogOut,
  Send,
  Settings,
  X,
} from "lucide-react";
import { apiFetch } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type { ChatAskResponse, ConnectedAccount } from "../types/api";
import { ChartRenderer } from "./ChartRenderer";
import { PlatformBadge } from "./PlatformIcons";

const mainNav = [
  { to: "/", label: "Dashboard", icon: LayoutGrid },
  { to: "/social", label: "Analytics", icon: BarChart2 },
  { to: "/website", label: "Website (GA4)", icon: Globe },
  { to: "/excel", label: "Excel Hub", icon: FileSpreadsheet },
  { to: "/assistant", label: "AI Assistant", icon: Bot, badge: "AI" },
  { to: "/settings", label: "Settings", icon: Settings },
];

const contentNav = [
  { to: "/social?type=post", label: "Post", icon: FileText, match: "type=post" },
  { to: "/social?type=reel", label: "Reels & Videos", icon: Film, match: "type=reel" },
  { to: "/social?type=carousel", label: "Carousels", icon: Layers, match: "type=carousel" },
];

const platformLabel: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  ga4: "Google Analytics",
};

export function Layout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quickPrompt, setQuickPrompt] = useState("");
  const [quickSessionId, setQuickSessionId] = useState<string | null>(null);
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickResult, setQuickResult] = useState<ChatAskResponse | null>(null);
  const [quickError, setQuickError] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: ["sidebar-accounts"],
    queryFn: () => apiFetch<ConnectedAccount[]>("/api/v1/accounts"),
  });

  async function handleQuickAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!quickPrompt.trim() || quickLoading) return;
    setQuickLoading(true);
    setQuickError(null);
    try {
      const resp = await apiFetch<ChatAskResponse>("/api/v1/chat/ask", {
        method: "POST",
        body: JSON.stringify({ question: quickPrompt.trim(), session_id: quickSessionId }),
      });
      setQuickSessionId(resp.session_id);
      setQuickResult(resp);
      setQuickPrompt("");
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : "Failed to ask assistant");
    } finally {
      setQuickLoading(false);
    }
  }

  const initials = (user?.full_name || "CO")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex min-h-screen bg-[#F5F6FA] text-slate-900">
      {/* Left Sidebar matching reference SaaS design */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-slate-200/80 bg-white px-4 py-5 md:flex">
        <div className="space-y-6">
          {/* Brand Logo */}
          <div className="flex items-center gap-2.5 px-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#5B5CE6] text-white font-bold shadow-xs">
              S
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-900">
              InsightPulse
            </span>
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1">
            {mainNav.map(({ to, label, icon: Icon, badge }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className={({ isActive }) => {
                  const active = isActive && !(to === "/social" && location.search.includes("type="));
                  return `flex items-center justify-between rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors ${
                    active
                      ? "bg-[#EEF0FF] text-[#4F46E5]"
                      : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`;
                }}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4" />
                  {label}
                </span>
                {badge && (
                  <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10px] font-semibold text-[#4F46E5]">
                    {badge}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>

          {/* CONTENT Section */}
          <div>
            <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Content
            </div>
            <nav className="space-y-1">
              {contentNav.map(({ to, label, icon: Icon, match }) => {
                const active = location.pathname === "/social" && location.search.includes(match);
                return (
                  <NavLink
                    key={to}
                    to={to}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors ${
                      active
                        ? "bg-[#EEF0FF] text-[#4F46E5]"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </NavLink>
                );
              })}
            </nav>
          </div>

          {/* CONNECTED Section */}
          <div>
            <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Connected
            </div>
            <div className="space-y-1.5">
              {(accountsQuery.data ?? []).map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs hover:bg-slate-50"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PlatformBadge platform={acc.platform} size="sm" />
                    <span className="truncate font-medium text-slate-700">
                      {platformLabel[acc.platform] ?? acc.platform}
                    </span>
                  </div>
                  <span className="ml-2 shrink-0 text-[11px] text-slate-400">
                    {acc.status === "connected" ? "Active" : acc.status}
                  </span>
                </div>
              ))}
              {accountsQuery.data && accountsQuery.data.length === 0 && (
                <div className="px-3 text-xs text-slate-400">No accounts linked</div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom User Profile */}
        <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-semibold text-[#4F46E5]">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-800">{user?.full_name}</div>
              <div className="truncate text-[11px] capitalize text-slate-400">{user?.role} Team</div>
            </div>
          </div>
          <button
            onClick={logout}
            title="Sign out"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile header */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#5B5CE6] text-xs font-bold text-white">
              S
            </div>
            <span className="text-sm font-bold text-slate-900">InsightPulse</span>
          </div>
          <button
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#5B5CE6] px-3 py-1.5 text-xs font-medium text-white"
          >
            <Bot className="h-3.5 w-3.5" />
            AI Ask
          </button>
        </header>

        <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 md:hidden">
          {mainNav.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium ${
                  isActive ? "bg-[#EEF0FF] text-[#4F46E5]" : "text-slate-500"
                }`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>

        <main className="flex-1 p-5 md:p-7">
          <Outlet context={{ openAiDrawer: () => setDrawerOpen(true) }} />
        </main>
      </div>

      {/* Quick AI Copilot Drawer */}
      {drawerOpen && (
        <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EEF0FF] text-[#4F46E5]">
                <Bot className="h-4 w-4" />
              </div>
              AI Analytics Copilot
            </div>
            <button onClick={() => setDrawerOpen(false)} className="text-slate-400 hover:text-slate-700">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex-1 space-y-4 overflow-y-auto p-5 bg-[#F8F9FC]">
            {!quickResult && !quickError && (
              <p className="text-xs text-slate-500">
                Ask any question about Instagram, Facebook, LinkedIn, GA4 traffic, or uploaded Excel spreadsheets.
              </p>
            )}
            {quickError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                {quickError}
              </div>
            )}
            {quickResult && (
              <div className="space-y-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm whitespace-pre-wrap text-slate-700 shadow-xs">
                  {quickResult.answer}
                </div>
                {quickResult.chart_spec && <ChartRenderer spec={quickResult.chart_spec} height={210} />}
              </div>
            )}
          </div>
          <form onSubmit={handleQuickAsk} className="flex gap-2 border-t border-slate-100 bg-white p-4">
            <input
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder="e.g. Why did our top reel go viral?"
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#5B5CE6] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={quickLoading}
              className="rounded-xl bg-[#5B5CE6] px-3.5 py-2 text-white hover:bg-[#4F46E5] disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
