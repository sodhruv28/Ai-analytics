import { useEffect } from "react";
import { ExternalLink, X } from "lucide-react";
import type { SocialPost } from "../types/api";
import { PlatformBadge, formatCompact } from "./PlatformIcons";

interface PostDetailModalProps {
  post: SocialPost | null;
  onClose: () => void;
}

export function PostDetailModal({ post, onClose }: PostDetailModalProps) {
  useEffect(() => {
    if (!post) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [post, onClose]);

  if (!post) return null;

  const metrics: Array<{ label: string; value: string }> = [
    { label: "Likes", value: formatCompact(post.likes) },
    { label: "Comments", value: formatCompact(post.comments) },
    { label: "Shares", value: formatCompact(post.shares) },
    { label: "Saves", value: formatCompact(post.saves) },
    { label: "Views", value: formatCompact(post.views) },
    { label: "Reach", value: formatCompact(post.reach) },
    { label: "Impressions", value: formatCompact(post.impressions) },
    {
      label: "Eng. Rate",
      value: post.engagement_rate !== null ? `${post.engagement_rate}%` : "Unavailable",
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Post details"
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <PlatformBadge platform={post.platform} />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold capitalize text-slate-900">
                  {post.platform}
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600">
                  {post.media_type}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Published {new Date(post.published_at).toLocaleString()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close post details"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Caption
            </p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
              {post.caption || "No caption"}
            </p>
          </div>

          {post.hashtags && post.hashtags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {post.hashtags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-md bg-[#EEF0FF] px-2 py-0.5 text-[11px] font-medium text-[#5B5CE6]"
                >
                  {tag.startsWith("#") ? tag : `#${tag}`}
                </span>
              ))}
            </div>
          )}

          {/* Metric Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {metrics.map((m) => (
              <div
                key={m.label}
                className="rounded-xl border border-slate-100 bg-[#F8F9FC] px-3 py-2.5"
              >
                <div className="text-[11px] text-slate-400">{m.label}</div>
                <div
                  className={`mt-0.5 text-sm font-bold ${
                    m.value === "Unavailable" ? "font-medium italic text-slate-400" : "text-slate-900"
                  }`}
                >
                  {m.value}
                </div>
              </div>
            ))}
          </div>

          {(post.ai_summary || post.ai_topic || post.ai_sentiment) && (
            <div className="rounded-xl border border-indigo-100 bg-[#F8F9FF] p-3.5">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5B5CE6]">
                  AI Analysis
                </span>
                {post.ai_topic && (
                  <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    Topic: {post.ai_topic}
                  </span>
                )}
                {post.ai_sentiment && (
                  <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                    Sentiment: {post.ai_sentiment}
                  </span>
                )}
              </div>
              {post.ai_summary && (
                <p className="text-xs leading-relaxed text-slate-600">{post.ai_summary}</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-400">
            <span>
              {post.metrics_updated_at
                ? `Metrics synced: ${new Date(post.metrics_updated_at).toLocaleString()}`
                : "Sync timestamp unavailable"}
            </span>
            {post.permalink && (
              <a
                href={post.permalink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#5B5CE6] hover:underline"
              >
                View original <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
