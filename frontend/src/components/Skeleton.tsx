export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-lg bg-slate-200/75 ${className}`}
    />
  );
}

export function KpiCardSkeleton() {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex items-center justify-between">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-4 w-4 rounded-md" />
      </div>
      <Skeleton className="mt-3 h-7 w-20" />
      <Skeleton className="mt-2 h-2.5 w-16" />
    </div>
  );
}

export function PlatformKpiCardSkeleton() {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex items-center gap-2.5">
        <Skeleton className="h-7 w-7 rounded-lg" />
        <Skeleton className="h-3.5 w-24" />
      </div>
      <div className="mt-4 flex items-baseline justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-20" />
          <Skeleton className="h-2.5 w-14" />
        </div>
        <Skeleton className="h-5 w-12 rounded-full" />
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-12" />
          <Skeleton className="h-2.5 w-14" />
        </div>
        <div className="flex flex-col items-end space-y-1.5">
          <Skeleton className="h-3.5 w-12" />
          <Skeleton className="h-2.5 w-14" />
        </div>
      </div>
    </div>
  );
}

export function ChartSkeleton({ height = 250 }: { height?: number }) {
  const bars = [42, 68, 54, 86, 62, 74, 48, 90, 66, 78, 52, 82];
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-52" />
        </div>
        <Skeleton className="h-7 w-28 rounded-xl" />
      </div>
      <div
        className="flex items-end gap-2.5 rounded-xl border border-slate-100 bg-[#FAFBFD] px-4 pb-4 pt-8"
        style={{ height }}
      >
        {bars.map((pct, i) => (
          <div
            key={i}
            className="flex-1 animate-pulse rounded-t-md bg-slate-200/75"
            style={{ height: `${pct}%` }}
          />
        ))}
      </div>
    </div>
  );
}

export function TableRowsSkeleton({
  rows = 5,
  cols = 4,
}: {
  rows?: number;
  cols?: number;
}) {
  const widths = ["w-28", "w-44", "w-16", "w-14", "w-20", "w-16"];
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <tr key={rIdx} className="border-b border-slate-50 last:border-0">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <td key={cIdx} className="py-3 pr-3 last:pr-0">
              <Skeleton
                className={`h-3.5 ${widths[(rIdx + cIdx) % widths.length]} ${
                  cIdx >= cols - 2 ? "ml-auto" : ""
                }`}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function WorkspaceShellSkeleton() {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F5F6FA]">
      {/* Sidebar Skeleton */}
      <aside className="hidden h-full w-64 shrink-0 flex-col justify-between border-r border-slate-200/80 bg-white p-4 md:flex">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
            <Skeleton className="h-9 w-9 rounded-xl" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-2.5 w-28" />
            </div>
          </div>
          <div className="space-y-2">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <Skeleton key={i} className="h-9 w-full rounded-xl" />
            ))}
          </div>
          <div className="space-y-2 pt-2">
            <Skeleton className="h-2.5 w-16" />
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-8 w-full rounded-xl" />
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2.5 border-t border-slate-100 pt-3">
          <Skeleton className="h-9 w-9 rounded-full" />
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-2.5 w-20" />
          </div>
        </div>
      </aside>

      {/* Main Content Skeleton */}
      <main className="flex-1 space-y-6 overflow-hidden p-5 md:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <Skeleton className="h-6 w-52" />
            <Skeleton className="h-3 w-36" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-9 w-28 rounded-xl" />
            <Skeleton className="h-9 w-28 rounded-xl" />
            <Skeleton className="h-9 w-28 rounded-xl" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <PlatformKpiCardSkeleton />
          <PlatformKpiCardSkeleton />
          <PlatformKpiCardSkeleton />
          <PlatformKpiCardSkeleton />
        </div>
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <ChartSkeleton height={250} />
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 lg:col-span-5">
            <Skeleton className="mb-4 h-4 w-24" />
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-14 w-full rounded-xl" />
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
