import type { ReactNode } from "react";

interface KpiCardProps {
  label: string;
  value: number | string | null | undefined;
  suffix?: string;
  subtext?: string;
  icon?: ReactNode;
}

export function formatMetric(val: number | string | null | undefined, suffix = ""): string {
  if (val === null || val === undefined) return "Unavailable";
  if (typeof val === "number") {
    return `${val.toLocaleString()}${suffix}`;
  }
  return `${val}${suffix}`;
}

export function KpiCard({ label, value, suffix = "", subtext, icon }: KpiCardProps) {
  const isUnavailable = value === null || value === undefined;
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex items-center justify-between text-xs font-medium text-slate-500">
        <span>{label}</span>
        {icon && <span className="text-[#5B5CE6]">{icon}</span>}
      </div>
      <div
        className={`mt-2 text-2xl font-bold tracking-tight ${
          isUnavailable ? "text-slate-400 text-base italic font-medium" : "text-slate-900"
        }`}
      >
        {formatMetric(value, suffix)}
      </div>
      {subtext && <p className="mt-1 text-xs text-slate-400">{subtext}</p>}
    </div>
  );
}
