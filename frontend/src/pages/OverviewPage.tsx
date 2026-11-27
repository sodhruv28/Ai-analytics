import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Bell,
  Calendar,
  Download,
  Film,
  Heart,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import { apiFetch } from "../api/client";
import { formatCompact, PlatformBadge } from "../components/PlatformIcons";
import type {
  ContentPerformanceResponse,
  EngagementSeriesResponse,
  OverviewKPI,
  SocialPost,
  WebsiteAnalyticsResponse,
} from "../types/api";

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function mediaThumb(mediaType: string) {
  if (mediaType === "reel" || mediaType === "video") {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-[#5B5CE6]">
        <Film className="h-4 w-4" />
      </div>
    );
  }
  if (mediaType === "carousel") {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
        <Layers className="h-4 w-4" />
      </div>
    );
  }
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
      <ImageIcon className="h-4 w-4" />
    </div>
  );
}

export function OverviewPage() {
  const outletCtx = useOutletContext<{ openAiDrawer?: () => void } | null>();
  const [rangeDays, setRangeDays] = useState<7 | 30 | 90>(30);
  const [platformFilter, setPlatformFilter] = useState<string>("");
  const [chartDays, setChartDays] = useState<30 | 90 | 365>(30);

  const startDate = isoDaysAgo(rangeDays);
  const endDate = isoDaysAgo(0);

  const overviewQuery = useQuery({
    queryKey: ["overview", startDate, endDate],
    queryFn: () =>
      apiFetch<OverviewKPI>(`/api/v1/analytics/overview?start_date=${startDate}&end_date=${endDate}`),
  });

  const websiteQuery = useQuery({
    queryKey: ["overview-website", startDate, endDate],
    queryFn: () =>
      apiFetch<WebsiteAnalyticsResponse>(
        `/api/v1/analytics/website?start_date=${startDate}&end_date=${endDate}&granularity=daily`
      ),
  });

  const engagementSeriesQuery = useQuery({
    queryKey: ["engagement-series", chartDays, platformFilter],
    queryFn: () => {
      const p = new URLSearchParams({ days: String(chartDays) });
      if (platformFilter) p.set("platform", platformFilter);
      return apiFetch<EngagementSeriesResponse>(`/api/v1/analytics/engagement-series?${p.toString()}`);
    },
  });

  const topPostsQuery = useQuery({
    queryKey: ["overview-top-posts", platformFilter, startDate, endDate],
    queryFn: () => {
      const p = new URLSearchParams({
        sort_by: "engagement",
        limit: "4",
        start_date: startDate,
        end_date: endDate,
      });
      if (platformFilter) p.set("platform", platformFilter);
      return apiFetch<SocialPost[]>(`/api/v1/analytics/posts?${p.toString()}`);
    },
  });

  const contentQuery = useQuery({
    queryKey: ["overview-content", platformFilter, startDate, endDate],
    queryFn: () => {
      const p = new URLSearchParams({
        group_by: "media_type",
        start_date: startDate,
        end_date: endDate,
      });
      if (platformFilter) p.set("platform", platformFilter);
      return apiFetch<ContentPerformanceResponse>(`/api/v1/analytics/content?${p.toString()}`);
    },
  });

  function handleExportCsv() {
    if (!overviewQuery.data) return;
    const rows = [
      ["Platform", "Followers", "Growth %", "Followers Gained", "Eng Rate %", "Posts", "Reach", "Impressions"],
      ...overviewQuery.data.platform_breakdown.map((p) => [
        p.platform,
        p.followers ?? "Unavailable",
        p.growth_percent ?? "Unavailable",
        p.followers_gained ?? "Unavailable",
        p.avg_engagement_rate ?? "Unavailable",
        p.posts,
        p.reach ?? "Unavailable",
        p.impressions ?? "Unavailable",
      ]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `company-analytics-${startDate}-to-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (overviewQuery.isLoading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading performance dashboard...</div>;
  }
  if (overviewQuery.error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {(overviewQuery.error as Error).message}
      </div>
    );
  }

  const ov = overviewQuery.data!;
  const platformsMap = new Map(ov.platform_breakdown.map((p) => [p.platform, p]));
  const visiblePlatforms = (["instagram", "facebook", "linkedin"] as const).filter(
    (p) => !platformFilter || p === platformFilter
  );

  const gaTotals = websiteQuery.data?.totals;
  const sentiment = contentQuery.data?.sentiment;
  const formatGroups = contentQuery.data?.groups ?? [];
  const maxFormatEng = Math.max(...formatGroups.map((g) => g.total_engagements ?? 0), 1);

  const rankedPlatforms = [...ov.platform_breakdown].sort(
    (a, b) => (b.followers ?? 0) - (a.followers ?? 0)
  );

  return (
    <div className="space-y-5">
      {/* Top Header Bar matching reference UI */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Social Media Performance</h1>
          <p className="text-xs text-slate-400">
            {platformFilter ? platformFilter.toUpperCase() : "All platforms"} · Last {rangeDays} days
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={rangeDays}
              onChange={(e) => setRangeDays(Number(e.target.value) as 7 | 30 | 90)}
              className="bg-transparent focus:outline-none"
            >
              <option value={7}>Last 7 Days</option>
              <option value={30}>Last 30 Days</option>
              <option value={90}>Last 90 Days</option>
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs">
            <Sparkles className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="bg-transparent focus:outline-none"
            >
              <option value="">All Platforms</option>
              <option value="instagram">Instagram</option>
              <option value="facebook">Facebook</option>
              <option value="linkedin">LinkedIn</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => outletCtx?.openAiDrawer?.()}
            title="Open AI Analytics Copilot"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs hover:bg-slate-50"
          >
            <Bell className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-[#5B5CE6] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#4F46E5]"
          >
            <Download className="h-3.5 w-3.5" />
            Export Report
          </button>
        </div>
      </div>

      {/* Row 1: Platform KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {visiblePlatforms.map((plat) => {
          const item = platformsMap.get(plat);
          const growthPct = item?.growth_percent;
          const gained = item?.followers_gained;
          return (
            <div
              key={plat}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <div className="flex items-center gap-2.5">
                <PlatformBadge platform={plat} />
                <span className="text-sm font-semibold capitalize text-slate-800">{plat}</span>
              </div>

              <div className="mt-4 flex items-baseline justify-between">
                <div>
                  <div className="text-2xl font-bold tracking-tight text-slate-900">
                    {formatCompact(item?.followers)}
                  </div>
                  <div className="text-[11px] text-slate-400">Followers</div>
                </div>
                {growthPct !== null && growthPct !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      growthPct >= 0
                        ? "bg-emerald-50 text-emerald-600"
                        : "bg-rose-50 text-rose-600"
                    }`}
                  >
                    {growthPct >= 0 ? `+${growthPct}%` : `${growthPct}%`}
                  </span>
                )}
              </div>

              <div className="mt-4 grid grid-cols-2 border-t border-slate-100 pt-3">
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    {item?.avg_engagement_rate !== null && item?.avg_engagement_rate !== undefined
                      ? `${item.avg_engagement_rate}%`
                      : "N/A"}
                  </div>
                  <div className="text-[11px] text-slate-400">Eng. Rate</div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-semibold text-slate-800">
                    {gained !== null && gained !== undefined
                      ? gained >= 0
                        ? `+${formatCompact(gained)}`
                        : formatCompact(gained)
                      : "N/A"}
                  </div>
                  <div className="text-[11px] text-slate-400">This period</div>
                </div>
              </div>
            </div>
          );
        })}

        {/* Website (GA4) Card */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2.5">
            <PlatformBadge platform="ga4" />
            <span className="text-sm font-semibold text-slate-800">Website (GA4)</span>
          </div>
          <div className="mt-4 flex items-baseline justify-between">
            <div>
              <div className="text-2xl font-bold tracking-tight text-slate-900">
                {formatCompact(gaTotals?.sessions ?? ov.website_sessions)}
              </div>
              <div className="text-[11px] text-slate-400">Sessions</div>
            </div>
            {gaTotals?.engagement_rate !== null && gaTotals?.engagement_rate !== undefined && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-600">
                {gaTotals.engagement_rate}% ER
              </span>
            )}
          </div>
          <div className="mt-4 grid grid-cols-2 border-t border-slate-100 pt-3">
            <div>
              <div className="text-xs font-semibold text-slate-800">
                {formatCompact(gaTotals?.active_users ?? ov.website_users)}
              </div>
              <div className="text-[11px] text-slate-400">Active Users</div>
            </div>
            <div className="text-right">
              <div className="text-xs font-semibold text-slate-800">
                {formatCompact(gaTotals?.page_views ?? ov.website_page_views)}
              </div>
              <div className="text-[11px] text-slate-400">Page Views</div>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Engagement Overview (Left 7 cols) + Top Posts (Right 5 cols) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Engagement Overview</h2>
              <p className="text-xs text-slate-400">Likes, comments, shares across platforms</p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {([
                [30, "30D"],
                [90, "90D"],
                [365, "1Y"],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setChartDays(val)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    chartDays === val
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer>
              <ComposedChart data={engagementSeriesQuery.data?.series ?? []}>
                <defs>
                  <linearGradient id="likesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#5B5CE6" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#5B5CE6" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E2E8F0",
                    borderRadius: "10px",
                    fontSize: "12px",
                    boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="likes"
                  name="Likes"
                  stroke="#5B5CE6"
                  strokeWidth={2.2}
                  fill="url(#likesGrad)"
                />
                <Line
                  type="monotone"
                  dataKey="comments"
                  name="Comments"
                  stroke="#0EA5E9"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="shares"
                  name="Shares"
                  stroke="#64748B"
                  strokeWidth={1.8}
                  strokeDasharray="4 4"
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-2 flex items-center justify-center gap-6 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-[#5B5CE6]" /> Likes
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-[#0EA5E9]" /> Comments
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-b-2 border-dashed border-slate-500" /> Shares
            </span>
          </div>
        </div>

        {/* Top Posts */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-5">
          <div className="mb-4 flex items-start justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Top Posts</h2>
              <p className="text-xs text-slate-400">Best performing this period</p>
            </div>
            <Link to="/social" className="text-xs font-semibold text-[#5B5CE6] hover:underline">
              All Posts
            </Link>
          </div>

          <div className="space-y-2.5">
            {(topPostsQuery.data ?? []).map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 transition-colors hover:bg-slate-100/70"
              >
                {mediaThumb(p.media_type)}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-800">{p.caption}</p>
                  <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Heart className="h-3 w-3 fill-rose-500 text-rose-500" />
                      {formatCompact(p.likes)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="h-3 w-3 text-slate-400" />
                      {formatCompact(p.comments)}
                    </span>
                    <span className="uppercase text-[10px] font-semibold text-slate-400">
                      {p.platform}
                    </span>
                    {p.viral_score !== null && p.viral_score >= 2.0 && (
                      <span className="ml-auto rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                        {p.viral_score}x
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 3: Sentiment & Format Breakdown (Left 6 cols) + Platform Performance Benchmark (Right 6 cols) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-6">
          <h2 className="text-base font-semibold text-slate-900">Content Sentiment &amp; Formats</h2>
          <p className="text-xs text-slate-400">AI post classification &amp; engagement by format</p>

          <div className="mt-4 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900">{sentiment?.total ?? 0}</span>
            <span className="text-xs text-slate-400">Analyzed posts</span>
          </div>

          <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 gap-1">
            <div
              className="rounded-full bg-emerald-500"
              style={{ width: `${sentiment?.positive_pct ?? 0}%` }}
            />
            <div
              className="rounded-full bg-slate-300"
              style={{ width: `${sentiment?.neutral_pct ?? 0}%` }}
            />
            <div
              className="rounded-full bg-rose-500"
              style={{ width: `${sentiment?.negative_pct ?? 0}%` }}
            />
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Positive {sentiment?.positive_pct ?? 0}%
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-slate-400" />
              Neutral {sentiment?.neutral_pct ?? 0}%
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              Negative {sentiment?.negative_pct ?? 0}%
            </span>
          </div>

          <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
            {formatGroups.slice(0, 3).map((g, idx) => {
              const pctWidth = Math.max(8, Math.round(((g.total_engagements ?? 0) / maxFormatEng) * 100));
              const barColors = ["bg-emerald-500", "bg-amber-500", "bg-sky-500"];
              return (
                <div key={g.group} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <div className="col-span-4 flex items-center gap-2 font-medium capitalize text-slate-700">
                    {mediaThumb(g.group)}
                    <span className="truncate">{g.group}</span>
                  </div>
                  <div className="col-span-5">
                    <div className="h-2 w-full rounded-full bg-slate-100">
                      <div
                        className={`h-2 rounded-full ${barColors[idx % barColors.length]}`}
                        style={{ width: `${pctWidth}%` }}
                      />
                    </div>
                  </div>
                  <div className="col-span-3 flex justify-end gap-2 text-right">
                    <span className="font-semibold text-slate-800">
                      {formatCompact(g.total_engagements)}
                    </span>
                    <span className="text-slate-400">
                      {g.aggregate_engagement_rate !== null ? `${g.aggregate_engagement_rate}%` : "—"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Platform Performance Ranking Table */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-6">
          <div className="mb-4 flex items-start justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Platform Benchmark</h2>
              <p className="text-xs text-slate-400">Internal channel performance ranking</p>
            </div>
            <Link to="/social" className="text-xs font-semibold text-[#5B5CE6] hover:underline">
              Details
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2">Platform</th>
                  <th className="py-2 text-right">Followers</th>
                  <th className="py-2 text-right">Eng. Rate</th>
                  <th className="py-2 text-right">Posts</th>
                  <th className="py-2 text-right">Growth</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rankedPlatforms.map((row, idx) => {
                  const isBest = row.platform === ov.best_platform;
                  return (
                    <tr
                      key={row.platform}
                      className={isBest ? "bg-[#F4F5FF]" : "hover:bg-slate-50/80"}
                    >
                      <td className="py-3 pr-2 font-medium text-slate-500">{idx + 1}</td>
                      <td className="py-3">
                        <div className="flex items-center gap-2.5">
                          <PlatformBadge platform={row.platform} size="sm" />
                          <div>
                            <div className="font-semibold capitalize text-slate-800">
                              {row.platform}
                              {isBest && (
                                <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] text-[#4F46E5]">
                                  Top
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {row.platform === "linkedin"
                                ? `${formatCompact(row.impressions)} impr`
                                : `${formatCompact(row.reach)} reach`}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 text-right font-semibold text-slate-800">
                        {formatCompact(row.followers)}
                      </td>
                      <td className="py-3 text-right font-semibold text-emerald-600">
                        {row.avg_engagement_rate !== null ? `${row.avg_engagement_rate}%` : "N/A"}
                      </td>
                      <td className="py-3 text-right text-slate-700">{row.posts}</td>
                      <td
                        className={`py-3 text-right font-semibold ${
                          (row.growth_percent ?? 0) >= 0 ? "text-emerald-600" : "text-rose-500"
                        }`}
                      >
                        {row.growth_percent !== null && row.growth_percent !== undefined
                          ? row.growth_percent >= 0
                            ? `+${row.growth_percent}%`
                            : `${row.growth_percent}%`
                          : "N/A"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
