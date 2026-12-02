import { useMemo, useState } from "react";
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
  Calendar,
  Download,
  Film,
  Filter,
  Globe,
  Heart,
  Image as ImageIcon,
  Layers,
  MessageCircle,
  Sparkles,
} from "lucide-react";
import { apiFetch } from "../api/client";
import { PlatformBadge, formatCompact } from "../components/PlatformIcons";
import { PostDetailModal } from "../components/PostDetailModal";
import {
  PlatformKpiCardSkeleton,
  Skeleton,
  TableRowsSkeleton,
} from "../components/Skeleton";
import { useBrandColor } from "../utils/brandTheme";
import type {
  ContentPerformanceResponse,
  EngagementSeriesResponse,
  OverviewKPI,
  SocialPost,
} from "../types/api";

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function csvCell(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatPostDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function mediaBadge(mediaType: string) {
  const mt = mediaType.toLowerCase();
  if (mt.includes("reel") || mt.includes("video")) {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-[#5B5CE6]">
        <Film className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (mt.includes("carousel")) {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
        <Layers className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
      <ImageIcon className="h-3.5 w-3.5" />
    </span>
  );
}

function GrowthPill({ val }: { val: number | null | undefined }) {
  if (val === null || val === undefined) {
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-400">
        N/A
      </span>
    );
  }
  const positive = val >= 0;
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        positive ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
      }`}
    >
      {positive ? `+${val}%` : `${val}%`}
    </span>
  );
}

export function OverviewPage() {
  const outletCtx = useOutletContext<{ openAiDrawer?: () => void } | null>();
  const brandColor = useBrandColor();
  const [rangeDays, setRangeDays] = useState<7 | 30 | 90>(30);
  const [platformFilter, setPlatformFilter] = useState<string>("");
  const [chartDays, setChartDays] = useState<7 | 30 | 90 | 365>(30);
  const [selectedPost, setSelectedPost] = useState<SocialPost | null>(null);

  const startDate = useMemo(() => isoDaysAgo(rangeDays), [rangeDays]);
  const endDate = useMemo(() => todayIso(), []);

  const handleRangeChange = (nextDays: 7 | 30 | 90) => {
    setRangeDays(nextDays);
    setChartDays(nextDays);
  };

  const { data: overview, isLoading: overviewLoading } = useQuery<OverviewKPI>({
    queryKey: ["overview", startDate, endDate],
    queryFn: () =>
      apiFetch<OverviewKPI>(
        `/api/v1/analytics/overview?start_date=${startDate}&end_date=${endDate}`
      ),
  });

  const { data: engagementSeries, isLoading: chartLoading } =
    useQuery<EngagementSeriesResponse>({
      queryKey: ["engagement-series", chartDays, platformFilter],
      queryFn: () => {
        const params = new URLSearchParams({ days: String(chartDays) });
        if (platformFilter) params.set("platform", platformFilter);
        return apiFetch<EngagementSeriesResponse>(
          `/api/v1/analytics/engagement-series?${params.toString()}`
        );
      },
    });

  const { data: topPosts = [], isLoading: postsLoading } = useQuery<SocialPost[]>({
    queryKey: ["top-posts", platformFilter, startDate, endDate],
    queryFn: () => {
      const params = new URLSearchParams({
        sort_by: "engagement",
        limit: "5",
        start_date: startDate,
        end_date: endDate,
      });
      if (platformFilter) params.set("platform", platformFilter);
      return apiFetch<SocialPost[]>(`/api/v1/analytics/posts?${params.toString()}`);
    },
  });

  const { data: contentData, isLoading: contentLoading } = useQuery<ContentPerformanceResponse>({
    queryKey: ["overview-content", platformFilter, startDate, endDate],
    queryFn: () => {
      const params = new URLSearchParams({
        group_by: "media_type",
        start_date: startDate,
        end_date: endDate,
      });
      if (platformFilter) params.set("platform", platformFilter);
      return apiFetch<ContentPerformanceResponse>(
        `/api/v1/analytics/content?${params.toString()}`
      );
    },
  });

  const exportCsv = () => {
    if (!overview) return;
    const rows = [
      ["Platform", "Followers", "Followers Gained", "Growth %", "Eng Rate %", "Posts"],
      ...overview.platform_breakdown.map((p) => [
        p.platform,
        p.followers ?? "Unavailable",
        p.followers_gained ?? "Unavailable",
        p.growth_percent ?? "Unavailable",
        p.avg_engagement_rate ?? "Unavailable",
        p.posts,
      ]),
    ];
    const csv = rows.map((r) => r.map(csvCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `analytics-report-${startDate}-to-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const socialPlatforms = (overview?.platform_breakdown ?? []).filter((p) =>
    platformFilter ? p.platform === platformFilter : true
  );

  const showWebsiteCard = !platformFilter;
  const kpiCount = socialPlatforms.length + (showWebsiteCard ? 1 : 0);
  const kpiGridCols =
    kpiCount <= 2
      ? "grid-cols-1 sm:grid-cols-2"
      : kpiCount >= 5
      ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
      : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-4";

  const rankedPlatforms = [...(overview?.platform_breakdown ?? [])]
    .filter((p) => (platformFilter ? p.platform === platformFilter : true))
    .sort((a, b) => (b.followers ?? -1) - (a.followers ?? -1));

  const sentiment = contentData?.sentiment;
  const formatGroups = contentData?.groups ?? [];
  const maxFormatEng = Math.max(1, ...formatGroups.map((g) => g.total_engagements ?? 0));

  return (
    <div className="space-y-6">
      {/* Top Header Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Social Media Performance
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            {platformFilter ? (
              <span className="capitalize">{platformFilter}</span>
            ) : (
              "All platforms"
            )}{" "}
            · Last {rangeDays} days
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date Range Select */}
          <div className="relative flex items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs">
            <Calendar className="mr-2 h-3.5 w-3.5 text-slate-400" />
            <select
              value={rangeDays}
              onChange={(e) => handleRangeChange(Number(e.target.value) as 7 | 30 | 90)}
              aria-label="Date range"
              className="bg-transparent pr-1 outline-none"
            >
              <option value={7}>Last 7 Days</option>
              <option value={30}>Last 30 Days</option>
              <option value={90}>Last 90 Days</option>
            </select>
          </div>

          {/* Platform Filter */}
          <div className="relative flex items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs">
            <Filter className="mr-2 h-3.5 w-3.5 text-slate-400" />
            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              aria-label="Platform filter"
              className="bg-transparent pr-1 outline-none"
            >
              <option value="">All Platforms</option>
              <option value="instagram">Instagram</option>
              <option value="facebook">Facebook</option>
              <option value="linkedin">LinkedIn</option>
              <option value="youtube">YouTube</option>
            </select>
          </div>

          {/* Quick AI Copilot Trigger */}
          <button
            type="button"
            onClick={() => outletCtx?.openAiDrawer?.()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-[#5B5CE6] hover:text-[#5B5CE6]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#5B5CE6]" />
            Ask AI
          </button>

          {/* Primary Export CTA */}
          <button
            type="button"
            onClick={exportCsv}
            disabled={!overview}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#5B5CE6] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#4B4CD6] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export Report
          </button>
        </div>
      </div>

      {/* Platform KPI Cards Row */}
      {overviewLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <PlatformKpiCardSkeleton />
          <PlatformKpiCardSkeleton />
          <PlatformKpiCardSkeleton />
          <PlatformKpiCardSkeleton />
        </div>
      ) : (
        <div className={`grid gap-4 ${kpiGridCols}`}>
          {socialPlatforms.map((p) => (
            <div
              key={p.platform}
              className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              <div className="flex items-center gap-2.5">
                <PlatformBadge platform={p.platform} />
                <span className="text-sm font-semibold capitalize text-slate-800">
                  {p.platform}
                </span>
              </div>

              <div className="mt-4 flex items-baseline justify-between">
                <div>
                  <div
                    className={`text-2xl font-bold tracking-tight ${
                      p.followers === null
                        ? "text-base font-medium italic text-slate-400"
                        : "text-slate-900"
                    }`}
                  >
                    {formatCompact(p.followers)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {p.platform === "youtube" ? "Subscribers" : "Followers"}
                  </div>
                </div>
                <GrowthPill val={p.growth_percent} />
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <div>
                  <div className="font-semibold text-slate-800">
                    {p.avg_engagement_rate !== null
                      ? `${p.avg_engagement_rate}%`
                      : "Unavailable"}
                  </div>
                  <div className="text-[11px] text-slate-400">Eng. Rate</div>
                </div>
                <div className="text-right">
                  <div className="font-semibold text-slate-800">
                    {p.followers_gained !== null
                      ? `${p.followers_gained >= 0 ? "+" : ""}${formatCompact(
                          p.followers_gained
                        )}`
                      : "Unavailable"}
                  </div>
                  <div className="text-[11px] text-slate-400">Period gain</div>
                </div>
              </div>
            </div>
          ))}

          {showWebsiteCard && (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-center gap-2.5">
                <PlatformBadge platform="ga4" />
                <span className="text-sm font-semibold text-slate-800">Website (GA4)</span>
              </div>

              <div className="mt-4 flex items-baseline justify-between">
                <div>
                  <div
                    className={`text-2xl font-bold tracking-tight ${
                      overview?.website_sessions === null ||
                      overview?.website_sessions === undefined
                        ? "text-base font-medium italic text-slate-400"
                        : "text-slate-900"
                    }`}
                  >
                    {formatCompact(overview?.website_sessions)}
                  </div>
                  <div className="text-[11px] text-slate-400">Sessions</div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-[#5B5CE6]">
                  <Globe className="h-3 w-3" />
                  GA4
                </span>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <div>
                  <div className="font-semibold text-slate-800">
                    {formatCompact(overview?.website_users)}
                  </div>
                  <div className="text-[11px] text-slate-400">Active Users</div>
                </div>
                <div className="text-right">
                  <div className="font-semibold text-slate-800">
                    {formatCompact(overview?.website_page_views)}
                  </div>
                  <div className="text-[11px] text-slate-400">Page Views</div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Middle Section: Engagement Overview + Top Posts */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Engagement Overview Area Chart */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Engagement Overview</h2>
              <p className="text-xs text-slate-400">
                Likes, comments, shares across platforms
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {(
                [
                  { label: "7D", value: 7 },
                  { label: "30D", value: 30 },
                  { label: "90D", value: 90 },
                  { label: "1Y", value: 365 },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setChartDays(opt.value)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    chartDays === opt.value
                      ? "bg-white text-slate-900 shadow-2xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[250px] w-full">
            {chartLoading ? (
              <div className="flex h-full items-end gap-2.5 rounded-xl border border-slate-100 bg-[#FAFBFD] px-4 pb-4 pt-8">
                {[38, 62, 50, 82, 58, 72, 46, 88, 64, 76, 52, 80].map((pct, idx) => (
                  <div
                    key={idx}
                    className="flex-1 animate-pulse rounded-t-md bg-slate-200/75"
                    style={{ height: `${pct}%` }}
                  />
                ))}
              </div>
            ) : !engagementSeries || engagementSeries.series.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">
                No engagement series data recorded for this window.
              </div>
            ) : (
              <ResponsiveContainer>
                <ComposedChart data={engagementSeries.series}>
                  <defs>
                    <linearGradient id="likesGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={brandColor} stopOpacity={0.18} />
                      <stop offset="95%" stopColor={brandColor} stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                  <XAxis
                    dataKey="period"
                    stroke="#94A3B8"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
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
                    stroke={brandColor}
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
                    stroke="#94A3B8"
                    strokeWidth={1.8}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-5 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3.5" style={{ backgroundColor: brandColor }} /> Likes
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 bg-sky-500" /> Comments
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 border-b-2 border-dashed border-slate-400" /> Shares
            </span>
          </div>
        </div>

        {/* Top Posts Card */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-5">
          <div className="mb-4 flex items-start justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Top Posts</h2>
              <p className="text-xs text-slate-400">
                Click any post to inspect full insights
              </p>
            </div>
            <Link
              to="/social"
              className="text-xs font-semibold text-[#5B5CE6] hover:underline"
            >
              All Posts
            </Link>
          </div>

          <div className="space-y-2.5">
            {postsLoading ? (
              [1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 rounded-xl border border-slate-100 bg-[#FAFBFD] p-2.5"
                >
                  <Skeleton className="h-7 w-7 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-3 w-4/5" />
                    <Skeleton className="h-2.5 w-1/2" />
                  </div>
                </div>
              ))
            ) : topPosts.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-400">
                No posts recorded for this range.
              </p>
            ) : (
              topPosts.slice(0, 4).map((post) => (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => setSelectedPost(post)}
                  className="flex w-full items-center gap-3 rounded-xl border border-slate-100 bg-[#FAFBFD] p-2.5 text-left transition hover:border-indigo-200 hover:bg-indigo-50/30"
                >
                  {mediaBadge(post.media_type)}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-slate-800">
                      {post.caption || "Untitled post"}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="h-3 w-3 text-rose-500" />
                        {formatCompact(post.likes)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="h-3 w-3 text-slate-400" />
                        {formatCompact(post.comments)}
                      </span>
                      <span className="capitalize text-slate-400">
                        {post.platform} · {formatPostDate(post.published_at)}
                      </span>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Section: Content Sentiment & Format Breakdown + Platform Benchmark */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Content Sentiment & Formats */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-5">
          <div className="mb-4 flex items-start justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Content Sentiment</h2>
              <p className="text-xs text-slate-400">
                Post & format sentiment analysis
              </p>
            </div>
            <span className="text-[11px] font-medium text-slate-400">Analyzed posts</span>
          </div>

          {contentLoading ? (
            <div className="space-y-4">
              <div className="flex items-baseline justify-between">
                <Skeleton className="h-7 w-16" />
                <Skeleton className="h-3 w-14" />
              </div>
              <Skeleton className="h-2.5 w-full rounded-full" />
              <div className="flex justify-between">
                <Skeleton className="h-2.5 w-20" />
                <Skeleton className="h-2.5 w-20" />
                <Skeleton className="h-2.5 w-20" />
              </div>
              <div className="space-y-3 border-t border-slate-100 pt-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="grid grid-cols-12 items-center gap-3">
                    <div className="col-span-4 flex items-center gap-2">
                      <Skeleton className="h-7 w-7 rounded-lg" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                    <div className="col-span-5">
                      <Skeleton className="h-2 w-full rounded-full" />
                    </div>
                    <div className="col-span-3 flex justify-end">
                      <Skeleton className="h-3 w-12" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-baseline justify-between">
                <div className="text-2xl font-bold text-slate-900">
                  {sentiment ? sentiment.total.toLocaleString() : "0"}
                </div>
                <span className="text-xs text-slate-400">Total posts</span>
              </div>

              {sentiment && sentiment.total > 0 ? (
                <>
                  <div className="mt-3 flex h-2.5 w-full gap-1 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="rounded-full bg-emerald-500"
                      style={{ width: `${sentiment.positive_pct ?? 0}%` }}
                    />
                    <div
                      className="rounded-full bg-slate-300"
                      style={{ width: `${sentiment.neutral_pct ?? 0}%` }}
                    />
                    <div
                      className="rounded-full bg-rose-500"
                      style={{ width: `${sentiment.negative_pct ?? 0}%` }}
                    />
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      Positive {sentiment.positive_pct ?? 0}%
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-slate-400" />
                      Neutral {sentiment.neutral_pct ?? 0}%
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-rose-500" />
                      Negative {sentiment.negative_pct ?? 0}%
                    </span>
                  </div>
                </>
              ) : (
                <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-400">
                  No sentiment classifications recorded for this date range.
                </p>
              )}

              {/* Content format breakdown rows */}
              <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
                {formatGroups.length === 0 ? (
                  <p className="text-xs text-slate-400">No format breakdown available.</p>
                ) : (
                  formatGroups.slice(0, 3).map((g, idx) => {
                    const pctWidth = Math.max(
                      8,
                      Math.round(((g.total_engagements ?? 0) / maxFormatEng) * 100)
                    );
                    const barColors = ["bg-emerald-500", "bg-amber-500", "bg-sky-500"];
                    return (
                      <div
                        key={g.group}
                        className="grid grid-cols-12 items-center gap-3 text-xs"
                      >
                        <div className="col-span-4 flex items-center gap-2 font-medium capitalize text-slate-700">
                          {mediaBadge(g.group)}
                          <span className="truncate">{g.group}</span>
                        </div>
                        <div className="col-span-5">
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${barColors[idx % barColors.length]}`}
                              style={{ width: `${pctWidth}%` }}
                            />
                          </div>
                        </div>
                        <div className="col-span-3 flex items-center justify-end gap-2 text-right">
                          <span className="font-semibold text-slate-800">
                            {formatCompact(g.total_engagements)}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {g.aggregate_engagement_rate !== null
                              ? `${g.aggregate_engagement_rate}%`
                              : "—"}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>

        {/* Platform Benchmark Table */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-7">
          <div className="mb-4 flex items-start justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Platform Benchmark</h2>
              <p className="text-xs text-slate-400">
                Internal company accounts performance ranking
              </p>
            </div>
            <Link
              to="/social"
              className="text-xs font-semibold text-[#5B5CE6] hover:underline"
            >
              Details
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 pr-2">#</th>
                  <th className="py-2.5 pr-3">Account</th>
                  <th className="py-2.5 pr-3 text-right">Followers</th>
                  <th className="py-2.5 pr-3 text-right">Eng. Rate</th>
                  <th className="py-2.5 pr-3 text-right">Posts</th>
                  <th className="py-2.5 text-right">Growth</th>
                </tr>
              </thead>
              <tbody>
                {overviewLoading ? (
                  <TableRowsSkeleton rows={3} cols={6} />
                ) : rankedPlatforms.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No platform metrics available for this filter.
                    </td>
                  </tr>
                ) : (
                  rankedPlatforms.map((p, idx) => (
                    <tr
                      key={p.platform}
                      className={`border-b border-slate-50 last:border-0 ${
                        idx === 0 ? "bg-[#F8F9FF]" : ""
                      }`}
                    >
                      <td className="py-3 pr-2 font-medium text-slate-400">{idx + 1}</td>
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2.5">
                          <PlatformBadge platform={p.platform} size="sm" />
                          <div>
                            <div className="font-semibold capitalize text-slate-900">
                              {p.platform}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              @{p.platform}_company
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-right font-semibold text-slate-800">
                        {formatCompact(p.followers)}
                      </td>
                      <td className="py-3 pr-3 text-right font-semibold text-emerald-600">
                        {p.avg_engagement_rate !== null
                          ? `${p.avg_engagement_rate}%`
                          : "Unavailable"}
                      </td>
                      <td className="py-3 pr-3 text-right text-slate-700">{p.posts}</td>
                      <td className="py-3 text-right font-semibold">
                        {p.growth_percent === null ? (
                          <span className="text-slate-400">N/A</span>
                        ) : (
                          <span
                            className={
                              p.growth_percent >= 0 ? "text-emerald-600" : "text-rose-500"
                            }
                          >
                            {p.growth_percent >= 0
                              ? `+${p.growth_percent}%`
                              : `${p.growth_percent}%`}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <PostDetailModal post={selectedPost} onClose={() => setSelectedPost(null)} />
    </div>
  );
}
