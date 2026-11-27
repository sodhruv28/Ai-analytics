import { Share2 } from "lucide-react";

export function PlatformBadge({
  platform,
  size = "md",
}: {
  platform: string;
  size?: "sm" | "md";
}) {
  const box = size === "sm" ? "h-6 w-6" : "h-7 w-7";
  const icon = size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4";
  const p = platform.toLowerCase();

  if (p === "instagram") {
    return (
      <span
        className={`inline-flex ${box} shrink-0 items-center justify-center rounded-lg bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white shadow-2xs`}
        title="Instagram"
      >
        <svg viewBox="0 0 24 24" fill="none" className={icon} aria-hidden="true">
          <rect
            x="3"
            y="3"
            width="18"
            height="18"
            rx="5"
            stroke="currentColor"
            strokeWidth="2.1"
          />
          <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="2.1" />
          <circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" />
        </svg>
      </span>
    );
  }

  if (p === "facebook") {
    return (
      <span
        className={`inline-flex ${box} shrink-0 items-center justify-center rounded-lg bg-[#1877F2] text-white shadow-2xs`}
        title="Facebook"
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className={icon} aria-hidden="true">
          <path d="M13.5 21v-7.6h2.55l.38-2.96H13.5V8.55c0-.86.24-1.44 1.47-1.44h1.57V4.46c-.27-.04-1.2-.12-2.29-.12-2.26 0-3.81 1.38-3.81 3.92v2.18H7.88v2.96h2.56V21h3.06Z" />
        </svg>
      </span>
    );
  }

  if (p === "linkedin") {
    return (
      <span
        className={`inline-flex ${box} shrink-0 items-center justify-center rounded-lg bg-[#0A66C2] text-white shadow-2xs`}
        title="LinkedIn"
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className={icon} aria-hidden="true">
          <path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22C14.37 8.22 13.48 9.21 13.02 9.93V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45C13.42 11.78 14.03 11.09 15.07 11.09C16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z" />
        </svg>
      </span>
    );
  }

  if (p === "ga4") {
    return (
      <span
        className={`inline-flex ${box} shrink-0 items-center justify-center rounded-lg bg-[#FFF4E5] text-[#F9AB00] ring-1 ring-[#F9AB00]/30 shadow-2xs`}
        title="Google Analytics 4"
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className={icon} aria-hidden="true">
          <rect x="16" y="4" width="4" height="16" rx="2" fill="#F9AB00" />
          <rect x="10" y="10" width="4" height="10" rx="2" fill="#E37400" />
          <circle cx="6" cy="18" r="2" fill="#E37400" />
        </svg>
      </span>
    );
  }

  if (p === "youtube") {
    return (
      <span
        className={`inline-flex ${box} shrink-0 items-center justify-center rounded-lg bg-[#FF0000] text-white shadow-2xs`}
        title="YouTube"
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className={icon} aria-hidden="true">
          <path d="M21.58 7.19a2.5 2.5 0 0 0-1.76-1.77C18.25 5 12 5 12 5s-6.25 0-7.82.42A2.5 2.5 0 0 0 2.42 7.19 26 26 0 0 0 2 12a26 26 0 0 0 .42 4.81 2.5 2.5 0 0 0 1.76 1.77C5.75 19 12 19 12 19s6.25 0 7.82-.42a2.5 2.5 0 0 0 1.76-1.77A26 26 0 0 0 22 12a26 26 0 0 0-.42-4.81ZM10 15V9l5.2 3L10 15Z" />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex ${box} shrink-0 items-center justify-center rounded-lg bg-slate-700 text-white`}
    >
      <Share2 className={icon} />
    </span>
  );
}

export function formatCompact(val: number | null | undefined): string {
  if (val === null || val === undefined) return "Unavailable";
  if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (Math.abs(val) >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return val.toLocaleString();
}
