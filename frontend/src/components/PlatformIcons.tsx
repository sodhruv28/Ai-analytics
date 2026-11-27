import { Globe, Share2 } from "lucide-react";

export function PlatformBadge({ platform, size = "md" }: { platform: string; size?: "sm" | "md" }) {
  const dim = size === "sm" ? "h-6 w-6 text-[10px]" : "h-7 w-7 text-xs";

  if (platform === "instagram") {
    return (
      <span
        className={`inline-flex ${dim} items-center justify-center rounded-lg bg-gradient-to-tr from-amber-500 via-pink-500 to-violet-600 font-bold text-white shadow-xs`}
      >
        IG
      </span>
    );
  }
  if (platform === "facebook") {
    return (
      <span
        className={`inline-flex ${dim} items-center justify-center rounded-lg bg-[#1877F2] font-bold text-white shadow-xs`}
      >
        f
      </span>
    );
  }
  if (platform === "linkedin") {
    return (
      <span
        className={`inline-flex ${dim} items-center justify-center rounded-lg bg-[#0A66C2] font-bold text-white shadow-xs`}
      >
        in
      </span>
    );
  }
  if (platform === "ga4") {
    return (
      <span
        className={`inline-flex ${dim} items-center justify-center rounded-lg bg-amber-500 text-white shadow-xs`}
      >
        <Globe className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className={`inline-flex ${dim} items-center justify-center rounded-lg bg-slate-700 text-white`}>
      <Share2 className="h-3.5 w-3.5" />
    </span>
  );
}

export function formatCompact(val: number | null | undefined): string {
  if (val === null || val === undefined) return "Unavailable";
  if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (Math.abs(val) >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return val.toLocaleString();
}
