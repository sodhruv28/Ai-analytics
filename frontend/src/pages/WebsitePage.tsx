import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Globe, MousePointerClick, TrendingUp, Users } from "lucide-react";
import { apiFetch } from "../api/client";
import { ChartRenderer } from "../components/ChartRenderer";
import { KpiCard, formatMetric } from "../components/KpiCard";
import {
  ChartSkeleton,
  KpiCardSkeleton,
  TableRowsSkeleton,
} from "../components/Skeleton";
import type { ChartSpec, WebsiteAnalyticsResponse } from "../types/api";

export function WebsitePage() {
  const [granularity, setGranularity] = useState<"daily" | "weekly" | "monthly">("daily");

  const { data, isLoading } = useQuery<WebsiteAnalyticsResponse>({
    queryKey: ["website", granularity],
    queryFn: () =>
      apiFetch<WebsiteAnalyticsResponse>(
        `/api/v1/analytics/website?granularity=${granularity}`
      ),
  });

  const totals = data?.totals;

  const trafficChart: ChartSpec = {
    type: "line",
    title: "Sessions & Active Users",
    xKey: "period",
    yKeys: ["sessions", "active_users"],
    data: data?.daily_series ?? [],
  };

  const channelChart: ChartSpec = {
    type: "bar",
    title: "Sessions by Acquisition Channel",
    xKey: "channel",
    yKeys: ["sessions", "engaged_sessions"],
    data: data?.channels ?? [],
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Website Analytics (GA4)
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Sessions, acquisition channels, engagement rate, and top landing pages
          </p>
        </div>

        <select
          value={granularity}
          onChange={(e) =>
            setGranularity(e.target.value as "daily" | "weekly" | "monthly")
          }
          aria-label="Time granularity"
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs outline-none focus:border-[#5B5CE6]"
        >
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCardSkeleton />
          <KpiCardSkeleton />
          <KpiCardSkeleton />
          <KpiCardSkeleton />
          <KpiCardSkeleton />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard
            label="Active Users"
            value={totals?.active_users}
            icon={<Users className="h-4 w-4" />}
          />
          <KpiCard
            label="Sessions"
            value={totals?.sessions}
            icon={<Globe className="h-4 w-4" />}
          />
          <KpiCard
            label="Page Views"
            value={totals?.page_views}
            icon={<MousePointerClick className="h-4 w-4" />}
          />
          <KpiCard
            label="Conversions"
            value={totals?.conversions}
            icon={<TrendingUp className="h-4 w-4" />}
          />
          <KpiCard
            label="Engagement Rate"
            value={
              totals?.engagement_rate !== null && totals?.engagement_rate !== undefined
                ? Number((totals.engagement_rate * 100).toFixed(1))
                : null
            }
            suffix="%"
          />
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <ChartSkeleton height={260} />
          <ChartSkeleton height={260} />
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <ChartRenderer spec={trafficChart} />
          <ChartRenderer spec={channelChart} />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Traffic Sources Table */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h3 className="mb-4 text-sm font-semibold text-slate-900">Traffic Sources</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-2 pr-3">Source / Medium</th>
                  <th className="py-2 pr-3 text-right">Sessions</th>
                  <th className="py-2 text-right">Eng. Rate</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <TableRowsSkeleton rows={4} cols={3} />
                ) : !data || data.traffic_sources.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-400">
                      No traffic source data recorded for this window.
                    </td>
                  </tr>
                ) : (
                  data.traffic_sources.map((src) => (
                    <tr
                      key={src.source_medium}
                      className="border-b border-slate-50 last:border-0"
                    >
                      <td className="py-2.5 pr-3 font-medium text-slate-800">
                        {src.source_medium}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-slate-700">
                        {formatMetric(src.sessions)}
                      </td>
                      <td className="py-2.5 text-right font-semibold text-[#5B5CE6]">
                        {src.engagement_rate !== null
                          ? `${(src.engagement_rate * 100).toFixed(1)}%`
                          : "Unavailable"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Landing Pages Table */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h3 className="mb-4 text-sm font-semibold text-slate-900">Top Landing Pages</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-2 pr-3">Page Path</th>
                  <th className="py-2 pr-3 text-right">Page Views</th>
                  <th className="py-2 text-right">Sessions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <TableRowsSkeleton rows={4} cols={3} />
                ) : !data || data.landing_pages.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-400">
                      No landing page data recorded for this window.
                    </td>
                  </tr>
                ) : (
                  data.landing_pages.map((lp) => (
                    <tr
                      key={lp.landing_page}
                      className="border-b border-slate-50 last:border-0"
                    >
                      <td className="max-w-xs truncate py-2.5 pr-3 font-mono text-xs text-slate-700">
                        {lp.landing_page}
                      </td>
                      <td className="py-2.5 pr-3 text-right text-slate-700">
                        {formatMetric(lp.page_views)}
                      </td>
                      <td className="py-2.5 text-right text-slate-700">
                        {formatMetric(lp.sessions)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
