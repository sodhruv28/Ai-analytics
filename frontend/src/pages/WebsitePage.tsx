import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../api/client";
import { ChartRenderer } from "../components/ChartRenderer";
import { KpiCard } from "../components/KpiCard";
import type { WebsiteAnalyticsResponse } from "../types/api";

export function WebsitePage() {
  const [granularity, setGranularity] = useState<"daily" | "weekly" | "monthly">("daily");

  const query = useQuery({
    queryKey: ["website-analytics", granularity],
    queryFn: () =>
      apiFetch<WebsiteAnalyticsResponse>(`/api/v1/analytics/website?granularity=${granularity}`),
  });

  if (query.isLoading) {
    return <div className="text-sm text-slate-500">Loading GA4 website analytics...</div>;
  }
  if (query.error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {(query.error as Error).message}
      </div>
    );
  }

  const data = query.data!;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Website Analytics (GA4)</h1>
          <p className="text-xs text-slate-400">
            {data.start_date} to {data.end_date}
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
          {(["daily", "weekly", "monthly"] as const).map((g) => (
            <button
              key={g}
              onClick={() => setGranularity(g)}
              className={`rounded-lg px-3 py-1.5 font-medium capitalize ${
                granularity === g ? "bg-[#EEF0FF] text-[#4F46E5]" : "text-slate-500"
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard label="Active Users" value={data.totals.active_users} />
        <KpiCard label="Sessions" value={data.totals.sessions} />
        <KpiCard label="Engaged Sessions" value={data.totals.engaged_sessions} />
        <KpiCard label="Engagement Rate" value={data.totals.engagement_rate} suffix="%" />
        <KpiCard label="Page Views" value={data.totals.page_views} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartRenderer
          spec={{
            type: "line",
            title: `Sessions & Page Views (${granularity})`,
            xKey: "period",
            yKeys: ["sessions", "page_views"],
            data: data.daily_series as unknown as Array<Record<string, unknown>>,
          }}
        />
        <ChartRenderer
          spec={{
            type: "bar",
            title: "Traffic Channels (Sessions vs Engaged Sessions)",
            xKey: "channel",
            yKeys: ["sessions", "engaged_sessions"],
            data: data.channels as unknown as Array<Record<string, unknown>>,
          }}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Traffic Source / Medium</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-[10px] font-semibold uppercase text-slate-400">
              <tr>
                <th className="py-2">Source / Medium</th>
                <th className="py-2">Channel</th>
                <th className="py-2 text-right">Sessions</th>
                <th className="py-2 text-right">ER %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.traffic_sources.map((s) => (
                <tr key={s.source_medium}>
                  <td className="py-2.5 font-medium text-slate-800">{s.source_medium}</td>
                  <td className="py-2.5 text-slate-500">{s.channel}</td>
                  <td className="py-2.5 text-right text-slate-700">{s.sessions.toLocaleString()}</td>
                  <td className="py-2.5 text-right font-medium text-emerald-600">
                    {s.engagement_rate !== null ? `${s.engagement_rate}%` : "Unavailable"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Top Landing Pages</h2>
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-[10px] font-semibold uppercase text-slate-400">
              <tr>
                <th className="py-2">Landing Page</th>
                <th className="py-2 text-right">Page Views</th>
                <th className="py-2 text-right">Sessions</th>
                <th className="py-2 text-right">Active Users</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.landing_pages.map((pg) => (
                <tr key={pg.landing_page}>
                  <td className="py-2.5 font-mono font-medium text-[#4F46E5]">{pg.landing_page}</td>
                  <td className="py-2.5 text-right text-slate-700">{pg.page_views.toLocaleString()}</td>
                  <td className="py-2.5 text-right text-slate-700">{pg.sessions.toLocaleString()}</td>
                  <td className="py-2.5 text-right text-slate-700">{pg.active_users.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
