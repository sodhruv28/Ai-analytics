import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../api/client";
import { ChartRenderer } from "../components/ChartRenderer";
import { formatMetric } from "../components/KpiCard";
import { PlatformBadge } from "../components/PlatformIcons";
import type { ContentPerformanceResponse, SocialPost } from "../types/api";

export function SocialPage() {
  const [searchParams] = useSearchParams();
  const typeFilter = searchParams.get("type") || "";
  const [platform, setPlatform] = useState<string>("");
  const [sortBy, setSortBy] = useState<string>("engagement");
  const [groupBy, setGroupBy] = useState<"media_type" | "ai_topic">("ai_topic");

  const postsQuery = useQuery({
    queryKey: ["posts", platform, sortBy],
    queryFn: () => {
      const params = new URLSearchParams({ sort_by: sortBy, limit: "40" });
      if (platform) params.set("platform", platform);
      return apiFetch<SocialPost[]>(`/api/v1/analytics/posts?${params.toString()}`);
    },
  });

  const contentQuery = useQuery({
    queryKey: ["content-perf", platform, groupBy],
    queryFn: () => {
      const params = new URLSearchParams({ group_by: groupBy });
      if (platform) params.set("platform", platform);
      return apiFetch<ContentPerformanceResponse>(`/api/v1/analytics/content?${params.toString()}`);
    },
  });

  const filteredPosts = (postsQuery.data ?? []).filter((p) => {
    if (!typeFilter) return true;
    if (typeFilter === "reel") return p.media_type === "reel" || p.media_type === "video";
    return p.media_type === typeFilter;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Social &amp; Content Analytics {typeFilter ? `· ${typeFilter.toUpperCase()}` : ""}
          </h1>
          <p className="text-xs text-slate-400">
            Instagram Reach, Facebook Reach/Views, and LinkedIn Impressions kept separate
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs"
          >
            <option value="">All Platforms</option>
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
            <option value="linkedin">LinkedIn</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs"
          >
            <option value="engagement">Top Engagement</option>
            <option value="engagement_rate">Engagement Rate</option>
            <option value="viral_score">Viral Score</option>
            <option value="reach">Reach (IG/FB)</option>
            <option value="impressions">Impressions (LI)</option>
            <option value="recent">Most Recent</option>
          </select>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">Content Performance Comparison</h2>
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
            {(["ai_topic", "media_type"] as const).map((g) => (
              <button
                key={g}
                onClick={() => setGroupBy(g)}
                className={`rounded-lg px-3 py-1 font-medium ${
                  groupBy === g ? "bg-[#EEF0FF] text-[#4F46E5]" : "text-slate-500"
                }`}
              >
                {g === "ai_topic" ? "By AI Topic" : "By Format"}
              </button>
            ))}
          </div>
        </div>
        <ChartRenderer
          spec={{
            type: "bar",
            title: `Total Engagements by ${groupBy === "ai_topic" ? "AI Topic" : "Media Format"}`,
            xKey: "group",
            yKeys: ["total_engagements"],
            data: (contentQuery.data?.groups ?? []) as unknown as Array<Record<string, unknown>>,
          }}
        />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Platform / Type</th>
              <th className="px-4 py-3">Caption &amp; Topic</th>
              <th className="px-4 py-3">Likes</th>
              <th className="px-4 py-3">Comments</th>
              <th className="px-4 py-3">Shares / Reposts</th>
              <th className="px-4 py-3">Visibility</th>
              <th className="px-4 py-3">ER %</th>
              <th className="px-4 py-3">Viral</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredPosts.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50/80">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <PlatformBadge platform={p.platform} size="sm" />
                    <div>
                      <div className="font-semibold capitalize text-slate-800">{p.platform}</div>
                      <div className="text-slate-400">{p.media_type}</div>
                    </div>
                  </div>
                </td>
                <td className="max-w-xs px-4 py-3">
                  <div className="truncate font-medium text-slate-800">{p.caption}</div>
                  {p.ai_topic && (
                    <span className="mt-1 inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                      {p.ai_topic}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-700">{formatMetric(p.likes)}</td>
                <td className="px-4 py-3 text-slate-700">{formatMetric(p.comments)}</td>
                <td className="px-4 py-3 text-slate-700">{formatMetric(p.reposts ?? p.shares)}</td>
                <td className="px-4 py-3 text-slate-700">
                  {p.platform === "linkedin"
                    ? `${formatMetric(p.impressions)} impr`
                    : `${formatMetric(p.reach)} reach`}
                </td>
                <td className="px-4 py-3 font-medium text-emerald-600">
                  {p.engagement_rate !== null ? `${p.engagement_rate}%` : "Unavailable"}
                </td>
                <td className="px-4 py-3 font-semibold text-amber-600">
                  {p.viral_score !== null ? `${p.viral_score}x` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
