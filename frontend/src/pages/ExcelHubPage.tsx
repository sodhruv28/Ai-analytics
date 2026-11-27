import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, Play, Trash2, Upload } from "lucide-react";
import { apiFetch } from "../api/client";
import { ChartRenderer } from "../components/ChartRenderer";
import { Skeleton, TableRowsSkeleton } from "../components/Skeleton";
import { useAuth } from "../context/AuthContext";
import type { ChartSpec, ExcelDataset } from "../types/api";

interface ExcelRowItem {
  id: string;
  row_index: number;
  period_date: string | null;
  data: Record<string, unknown>;
}

interface ExcelQueryResult {
  dataset: string;
  group_by?: string;
  metric_column?: string;
  aggregation?: string;
  value?: number | null;
  rows?: Array<Record<string, unknown>>;
}

export function ExcelHubPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const qc = useQueryClient();

  const [selectedId, setSelectedId] = useState<string>("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("custom");
  const [file, setFile] = useState<File | null>(null);
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  const [groupBy, setGroupBy] = useState("");
  const [metricCol, setMetricCol] = useState("");
  const [aggregation, setAggregation] = useState<"sum" | "avg" | "min" | "max" | "count">("sum");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const { data: datasets = [], isLoading: datasetsLoading } = useQuery<ExcelDataset[]>({
    queryKey: ["excel-datasets"],
    queryFn: () => apiFetch<ExcelDataset[]>("/api/v1/excel/datasets"),
  });

  const activeDataset = datasets.find((d) => d.id === selectedId) ?? datasets[0];
  const activeDatasetId = activeDataset?.id ?? "";

  const { data: previewRows = [], isLoading: previewLoading } = useQuery<ExcelRowItem[]>({
    queryKey: ["excel-rows-preview", activeDatasetId],
    enabled: Boolean(activeDatasetId),
    queryFn: () =>
      apiFetch<ExcelRowItem[]>(
        `/api/v1/excel/datasets/${activeDatasetId}/rows?limit=20&offset=0`
      ),
  });

  const queryMutation = useMutation({
    mutationFn: () =>
      apiFetch<ExcelQueryResult>(`/api/v1/excel/datasets/${activeDatasetId}/query`, {
        method: "POST",
        body: JSON.stringify({
          group_by: groupBy || null,
          metric_column: metricCol || null,
          aggregation,
          start_date: startDate || null,
          end_date: endDate || null,
          limit: 50,
        }),
      }),
  });

  const handleSelectDataset = (id: string) => {
    setSelectedId(id);
    setGroupBy("");
    setMetricCol("");
    setStartDate("");
    setEndDate("");
    queryMutation.reset();
  };

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Choose an .xlsx, .xls, or .csv file first");
      const form = new FormData();
      form.append("file", file);
      form.append("name", name || file.name);
      form.append("category", category);
      return apiFetch<ExcelDataset>("/api/v1/excel/upload", {
        method: "POST",
        body: form,
      });
    },
    onSuccess: (ds) => {
      setName("");
      setFile(null);
      setUploadMsg(`Uploaded "${ds.name}" (${ds.row_count} rows).`);
      handleSelectDataset(ds.id);
      void qc.invalidateQueries({ queryKey: ["excel-datasets"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/api/v1/excel/datasets/${id}`, { method: "DELETE" }),
    onSuccess: (_data, deletedId) => {
      if (selectedId === deletedId) {
        handleSelectDataset("");
      }
      void qc.invalidateQueries({ queryKey: ["excel-datasets"] });
    },
  });

  const onUpload = (e: FormEvent) => {
    e.preventDefault();
    setUploadMsg(null);
    uploadMutation.mutate();
  };

  const resultRows = queryMutation.data?.rows;
  const scalarValue = queryMutation.data?.value;

  const displayRows: Array<Record<string, unknown>> =
    resultRows !== undefined
      ? resultRows
      : previewRows.map((r) => r.data);

  const isShowingQuery = Boolean(queryMutation.data);

  const chartSpec: ChartSpec | null =
    isShowingQuery &&
    resultRows &&
    resultRows.length > 0 &&
    queryMutation.data?.group_by
      ? {
          type: "bar",
          title: queryMutation.data.metric_column
            ? `${queryMutation.data.aggregation?.toUpperCase()} of ${queryMutation.data.metric_column} by ${queryMutation.data.group_by}`
            : `Row Count by ${queryMutation.data.group_by}`,
          xKey: queryMutation.data.group_by,
          yKeys: [queryMutation.data.metric_column || "count"],
          data: resultRows,
        }
      : null;

  const columns =
    displayRows.length > 0
      ? Object.keys(displayRows[0])
      : activeDataset?.columns_schema.map((c) => c.name) ?? [];

  const numericColumns =
    activeDataset?.columns_schema.filter((c) => c.dtype === "number") ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Excel &amp; Spreadsheet Hub
        </h1>
        <p className="mt-0.5 text-xs text-slate-400">
          Upload spreadsheets, preview parsed columns, and run aggregations or AI queries
        </p>
      </div>

      {/* Upload Spreadsheet Form (Admin only) */}
      <form
        onSubmit={onUpload}
        className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-[#5B5CE6]" />
            <h3 className="text-sm font-semibold text-slate-900">Upload Spreadsheet</h3>
          </div>
          {!isAdmin && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500">
              Admin role required to upload or delete datasets
            </span>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-4">
          <input
            type="text"
            placeholder="Dataset name (e.g. Q1 Campaign Spend)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={!isAdmin}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6] disabled:bg-slate-50"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={!isAdmin}
            aria-label="Dataset category"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6] disabled:bg-slate-50"
          >
            <option value="custom">Custom Data</option>
            <option value="marketing_spend">Marketing Spend</option>
            <option value="campaign_kpis">Campaign KPIs</option>
            <option value="content_calendar">Content Calendar</option>
          </select>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            disabled={!isAdmin}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 file:mr-2 file:rounded-lg file:border-0 file:bg-[#EEF0FF] file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-[#5B5CE6] disabled:bg-slate-50"
          />
          <button
            type="submit"
            disabled={!isAdmin || uploadMutation.isPending || !file}
            className="rounded-xl bg-[#5B5CE6] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#4B4CD6] disabled:opacity-50"
          >
            {uploadMutation.isPending ? "Parsing..." : "Upload & Parse"}
          </button>
        </div>

        {uploadMutation.isError && (
          <p className="mt-2.5 text-xs text-rose-600">
            {(uploadMutation.error as Error).message}
          </p>
        )}
        {uploadMsg && <p className="mt-2.5 text-xs text-emerald-600">{uploadMsg}</p>}
      </form>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Uploaded Datasets List */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">
            Datasets ({datasets.length})
          </h3>
          <div className="space-y-2">
            {datasetsLoading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-slate-100 bg-[#FAFBFD] p-3 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-4 w-4 rounded" />
                      <Skeleton className="h-3.5 w-40" />
                    </div>
                    <Skeleton className="h-2.5 w-28" />
                  </div>
                ))}
              </div>
            ) : datasets.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
                No spreadsheets uploaded yet.
              </p>
            ) : (
              datasets.map((d) => {
                const isSelected = activeDatasetId === d.id;
                return (
                  <div
                    key={d.id}
                    className={`flex items-start justify-between gap-2 rounded-xl border p-3 transition ${
                      isSelected
                        ? "border-[#5B5CE6] bg-[#EEF0FF]/70"
                        : "border-slate-100 bg-[#FAFBFD] hover:border-slate-200"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectDataset(d.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                        <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#5B5CE6]" />
                        <span className="truncate">{d.name}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        {d.row_count.toLocaleString()} rows · {d.columns_schema.length} cols
                        · {d.category}
                      </div>
                    </button>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => deleteMutation.mutate(d.id)}
                        disabled={deleteMutation.isPending}
                        title="Delete dataset"
                        aria-label={`Delete ${d.name}`}
                        className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Query Builder & Results */}
        <div className="space-y-5 lg:col-span-8">
          {datasetsLoading ? (
            <div className="space-y-5">
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-4">
                <Skeleton className="h-4 w-56" />
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <Skeleton key={i} className="h-9 w-full rounded-xl" />
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
                <Skeleton className="mb-4 h-4 w-36" />
                <table className="w-full">
                  <tbody>
                    <TableRowsSkeleton rows={5} cols={5} />
                  </tbody>
                </table>
              </div>
            </div>
          ) : !activeDataset ? (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center text-xs text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              Select or upload a spreadsheet to explore columns and run queries.
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Query &amp; Explore: {activeDataset.name}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Source: {activeDataset.source_filename} ({activeDataset.sheet_name})
                    </p>
                  </div>
                  {isShowingQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setGroupBy("");
                        setMetricCol("");
                        setStartDate("");
                        setEndDate("");
                        queryMutation.reset();
                      }}
                      className="text-xs font-medium text-[#5B5CE6] hover:underline"
                    >
                      Reset to row preview
                    </button>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Group By
                    </label>
                    <select
                      value={groupBy}
                      onChange={(e) => setGroupBy(e.target.value)}
                      aria-label="Group by column"
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
                    >
                      <option value="">None (raw rows)</option>
                      {activeDataset.columns_schema.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Metric
                    </label>
                    <select
                      value={metricCol}
                      onChange={(e) => setMetricCol(e.target.value)}
                      aria-label="Metric column"
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
                    >
                      <option value="">All / Count</option>
                      {numericColumns.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Aggregate
                    </label>
                    <select
                      value={aggregation}
                      onChange={(e) =>
                        setAggregation(
                          e.target.value as "sum" | "avg" | "min" | "max" | "count"
                        )
                      }
                      aria-label="Aggregation function"
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
                    >
                      <option value="sum">SUM</option>
                      <option value="avg">AVG</option>
                      <option value="min">MIN</option>
                      <option value="max">MAX</option>
                      <option value="count">COUNT</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      aria-label="Start date"
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      End Date
                    </label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      aria-label="End date"
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
                    />
                  </div>

                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => queryMutation.mutate()}
                      disabled={queryMutation.isPending}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#5B5CE6] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#4B4CD6] disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {queryMutation.isPending ? "Running..." : "Run Query"}
                    </button>
                  </div>
                </div>

                {queryMutation.isError && (
                  <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {(queryMutation.error as Error).message}
                  </p>
                )}
              </div>

              {/* Scalar Aggregation Result */}
              {isShowingQuery && scalarValue !== undefined && (
                <div className="rounded-2xl border border-indigo-100 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    {queryMutation.data?.aggregation?.toUpperCase()} of{" "}
                    {queryMutation.data?.metric_column}
                  </div>
                  <div className="mt-1 text-3xl font-bold text-[#5B5CE6]">
                    {scalarValue !== null ? scalarValue.toLocaleString() : "Unavailable"}
                  </div>
                </div>
              )}

              {chartSpec && <ChartRenderer spec={chartSpec} height={240} />}

              {/* Preview or Query Results Table */}
              {scalarValue === undefined && (
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-slate-900">
                      {isShowingQuery
                        ? `Query Results (${displayRows.length})`
                        : `Row Preview (${displayRows.length} of ${activeDataset.row_count.toLocaleString()})`}
                    </h4>
                    <div className="flex flex-wrap gap-1">
                      {activeDataset.columns_schema.slice(0, 5).map((col) => (
                        <span
                          key={col.name}
                          className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500"
                        >
                          {col.name} ({col.dtype})
                        </span>
                      ))}
                    </div>
                  </div>

                  {(previewLoading && !isShowingQuery) || queryMutation.isPending ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <tbody>
                          <TableRowsSkeleton
                            rows={6}
                            cols={Math.max(4, Math.min(6, columns.length || 5))}
                          />
                        </tbody>
                      </table>
                    </div>
                  ) : displayRows.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">
                      No matching rows returned.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            {columns.map((c) => (
                              <th key={c} className="whitespace-nowrap py-2 pr-4">
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {displayRows.map((row, idx) => (
                            <tr
                              key={idx}
                              className="border-b border-slate-50 last:border-0"
                            >
                              {columns.map((c) => (
                                <td
                                  key={c}
                                  className="whitespace-nowrap py-2 pr-4 text-slate-700"
                                >
                                  {row[c] === null || row[c] === undefined
                                    ? "Unavailable"
                                    : String(row[c])}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
