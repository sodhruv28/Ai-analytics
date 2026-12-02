import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, X } from "lucide-react";
import { apiFetch } from "../api/client";
import { ChartRenderer } from "../components/ChartRenderer";
import { formatMetric } from "../components/KpiCard";
import { PlatformBadge } from "../components/PlatformIcons";
import { PostDetailModal } from "../components/PostDetailModal";
import { ChartSkeleton, TableRowsSkeleton } from "../components/Skeleton";
import type { ChartSpec, ContentPerformanceResponse, SocialPost } from "../types/api";

const FORMAT_LABELS: Record<string, string> = {
  post: "Static Posts",
  reel: "Reels & Videos",
  carousel: "Carousels",
};

export function SocialPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const typeFilter = (searchParams.get("type") || "").toLowerCase();
  const [platform, setPlatform] = useState<string>("");
  const [sortBy, setSortBy] = useState<string>("engagement");
  const [selectedPost, setSelectedPost] = useState<SocialPost | null>(null);

  const updateTypeFilter = (nextType: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextType) {
      next.set("type", nextType);
    } else {
      next.delete("type");
    }
    setSearchParams(next);
  };

  const { data: posts = [], isLoading: postsLoading } = useQuery<SocialPost[]>({
    queryKey: ["posts", platform, sortBy],
    queryFn: () => {
      const q = new URLSearchParams({ sort_by: sortBy, limit: "50" });
      if (platform) q.set("platform", platform);
      return apiFetch<SocialPost[]>(`/api/v1/analytics/posts?${q.toString()}`);
    },
  });

  const { data: content, isLoading: contentLoading } = useQuery<ContentPerformanceResponse>({
    queryKey: ["content-perf", platform],
    queryFn: () => {
      const q = new URLSearchParams({ group_by: "media_type" });
      if (platform) q.set("platform", platform);
      return apiFetch<ContentPerformanceResponse>(`/api/v1/analytics/content?${q.toString()}`);
    },
  });

  const filteredPosts = typeFilter
    ? posts.filter((p) => {
        const mt = p.media_type.toLowerCase();
        if (typeFilter === "reel") return mt.includes("reel") || mt.includes("video");
        return mt.includes(typeFilter);
      })
    : posts;

  const formatChart: ChartSpec = {
    type: "bar",
    title: "Total Engagements by Content Format",
    xKey: "group",
    yKeys: ["total_engagements"],
    data: (content?.groups ?? []).map((g) => ({
      group: g.group,
      total_engagements: g.total_engagements ?? 0,
    })),
  };

  const hasActiveFilters = Boolean(platform || typeFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Social Media Analytics
            {typeFilter ? ` · ${FORMAT_LABELS[typeFilter] ?? typeFilter}` : ""}
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Post engagement, impressions, and format breakdown across connected channels
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            aria-label="Filter by platform"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs outline-none focus:border-[#5B5CE6]"
          >
            <option value="">All Platforms</option>
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
            <option value="linkedin">LinkedIn</option>
            <option value="youtube">YouTube</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => updateTypeFilter(e.target.value)}
            aria-label="Filter by content format"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs outline-none focus:border-[#5B5CE6]"
          >
            <option value="">All Formats</option>
            <option value="post">Static Posts</option>
            <option value="reel">Reels & Videos</option>
            <option value="carousel">Carousels</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort posts by"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs outline-none focus:border-[#5B5CE6]"
          >
            <option value="engagement">Top Engagement</option>
            <option value="views">Most Views</option>
            <option value="recent">Most Recent</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setPlatform("");
                updateTypeFilter("");
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-800"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      {contentLoading ? (
        <ChartSkeleton height={240} />
      ) : (
        <ChartRenderer spec={formatChart} height={240} />
      )}

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Posts ({filteredPosts.length})
          </h3>
          <span className="text-xs text-slate-400">
            Click a row to inspect full caption & AI summary
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pr-3">Platform</th>
                <th className="py-2.5 pr-3">Caption</th>
                <th className="py-2.5 pr-3">Format</th>
                <th className="py-2.5 pr-3 text-right">Likes</th>
                <th className="py-2.5 pr-3 text-right">Comments</th>
                <th className="py-2.5 pr-3 text-right">Views</th>
                <th className="py-2.5 pr-3 text-right">Eng. Rate</th>
                <th className="py-2.5 text-right">Link</th>
              </tr>
            </thead>
            <tbody>
              {postsLoading ? (
                <TableRowsSkeleton rows={6} cols={8} />
              ) : filteredPosts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    No posts match the selected platform or content format filter.
                  </td>
                </tr>
              ) : (
                filteredPosts.map((post) => (
                  <tr
                    key={post.id}
                    onClick={() => setSelectedPost(post)}
                    className="cursor-pointer border-b border-slate-50 transition hover:bg-slate-50/90 last:border-0"
                  >
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2">
                        <PlatformBadge platform={post.platform} size="sm" />
                        <span className="font-medium capitalize text-slate-700">
                          {post.platform}
                        </span>
                      </div>
                    </td>
                    <td className="max-w-xs truncate py-3 pr-3 font-medium text-slate-800">
                      {post.caption}
                    </td>
                    <td className="py-3 pr-3">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                        {post.media_type}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-right text-slate-700">
                      {formatMetric(post.likes)}
                    </td>
                    <td className="py-3 pr-3 text-right text-slate-700">
                      {formatMetric(post.comments)}
                    </td>
                    <td className="py-3 pr-3 text-right text-slate-700">
                      {formatMetric(post.views)}
                    </td>
                    <td className="py-3 pr-3 text-right font-semibold text-[#5B5CE6]">
                      {post.engagement_rate !== null
                        ? `${post.engagement_rate}%`
                        : "Unavailable"}
                    </td>
                    <td
                      className="py-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {post.permalink ? (
                        <a
                          href={post.permalink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#5B5CE6] hover:underline"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-slate-400">N/A</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PostDetailModal post={selectedPost} onClose={() => setSelectedPost(null)} />
    </div>
  );
}
