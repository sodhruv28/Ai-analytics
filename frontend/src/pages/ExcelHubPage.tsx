import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, Upload } from "lucide-react";
import { apiFetch } from "../api/client";
import { ChartRenderer } from "../components/ChartRenderer";
import type { ExcelDataset } from "../types/api";

export function ExcelHubPage() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [datasetName, setDatasetName] = useState("");
  const [category, setCategory] = useState("company_kpis");
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [groupBy, setGroupBy] = useState("");
  const [metricCol, setMetricCol] = useState("");
  const [aggregation, setAggregation] = useState("sum");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const datasetsQuery = useQuery({
    queryKey: ["excel-datasets"],
    queryFn: () => apiFetch<ExcelDataset[]>("/api/v1/excel/datasets"),
  });

  const activeDataset =
    datasetsQuery.data?.find((d) => d.id === selectedId) ?? datasetsQuery.data?.[0] ?? null;

  const queryMutation = useMutation({
    mutationFn: async (ds: ExcelDataset) =>
      apiFetch<{ rows?: Array<Record<string, unknown>>; value?: number | null; group_by?: string; metric_column?: string }>(
        `/api/v1/excel/datasets/${ds.id}/query`,
        {
          method: "POST",
          body: JSON.stringify({
            group_by: groupBy || null,
            metric_column: metricCol || null,
            aggregation,
            start_date: startDate || null,
            end_date: endDate || null,
          }),
        }
      ),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/excel/datasets/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setSelectedId(null);
      void queryClient.invalidateQueries({ queryKey: ["excel-datasets"] });
    },
  });

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !datasetName.trim()) return;
    setUploadError(null);
    const form = new FormData();
    form.append("file", file);
    form.append("name", datasetName.trim());
    form.append("category", category);

    try {
      const created = await apiFetch<ExcelDataset>("/api/v1/excel/upload", {
        method: "POST",
        body: form,
      });
      setFile(null);
      setDatasetName("");
      setSelectedId(created.id);
      await queryClient.invalidateQueries({ queryKey: ["excel-datasets"] });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Excel Hub</h1>
        <p className="text-xs text-slate-400">
          Upload company spreadsheets (.xlsx, .xls, .csv) with automatic currency &amp; date parsing
        </p>
      </div>

      <form
        onSubmit={handleUpload}
        className="grid gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] md:grid-cols-4"
      >
        <input
          type="text"
          required
          placeholder="Dataset name"
          value={datasetName}
          onChange={(e) => setDatasetName(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
        >
          <option value="company_kpis">Company KPIs</option>
          <option value="marketing">Marketing</option>
          <option value="linkedin_export">LinkedIn Export</option>
          <option value="custom">Custom</option>
        </select>
        <input
          type="file"
          accept=".csv,.xlsx,.xls"
          required
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#5B5CE6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4F46E5]"
        >
          <Upload className="h-4 w-4" />
          Upload Sheet
        </button>
        {uploadError && (
          <div className="md:col-span-4 text-xs text-rose-600">{uploadError}</div>
        )}
      </form>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h2 className="text-sm font-semibold text-slate-900">Uploaded Datasets</h2>
          {(datasetsQuery.data ?? []).map((ds) => (
            <div
              key={ds.id}
              onClick={() => setSelectedId(ds.id)}
              className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                activeDataset?.id === ds.id
                  ? "border-[#5B5CE6] bg-[#EEF0FF]/60"
                  : "border-slate-100 bg-slate-50/70 hover:border-slate-200"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-slate-800">{ds.name}</div>
                  <div className="text-xs text-slate-400">
                    {ds.row_count} rows · {ds.category}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteMutation.mutate(ds.id);
                  }}
                  className="text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:col-span-2">
          {!activeDataset ? (
            <div className="text-sm text-slate-400">Select or upload a dataset to query it.</div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">{activeDataset.name}</h2>
                <div className="flex flex-wrap gap-1">
                  {activeDataset.columns_schema.map((col) => (
                    <span key={col.name} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                      {col.name} ({col.dtype})
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-5">
                <select
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="">No Group By</option>
                  {activeDataset.columns_schema.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={metricCol}
                  onChange={(e) => setMetricCol(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="">All Columns</option>
                  {activeDataset.columns_schema
                    .filter((c) => c.dtype === "number")
                    .map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <select
                  value={aggregation}
                  onChange={(e) => setAggregation(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="sum">SUM</option>
                  <option value="avg">AVG</option>
                  <option value="min">MIN</option>
                  <option value="max">MAX</option>
                  <option value="count">COUNT</option>
                </select>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => queryMutation.mutate(activeDataset)}
                  className="rounded-xl bg-[#5B5CE6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4F46E5]"
                >
                  Run Query
                </button>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>End date (optional):</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-800"
                />
              </div>

              {queryMutation.data?.rows && queryMutation.data.group_by && (
                <ChartRenderer
                  spec={{
                    type: "bar",
                    title: `${activeDataset.name} (${aggregation.toUpperCase()})`,
                    xKey: queryMutation.data.group_by,
                    yKeys: [queryMutation.data.metric_column || "count"],
                    data: queryMutation.data.rows,
                  }}
                />
              )}

              {queryMutation.data?.rows && (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        {Object.keys(queryMutation.data.rows[0] ?? {}).map((k) => (
                          <th key={k} className="px-3 py-2 font-semibold">
                            {k}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {queryMutation.data.rows.map((row, idx) => (
                        <tr key={idx}>
                          {Object.values(row).map((val, cIdx) => (
                            <td key={cIdx} className="px-3 py-2 text-slate-700">
                              {val === null || val === undefined ? "Unavailable" : String(val)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
