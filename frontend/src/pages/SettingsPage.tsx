import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, UserPlus, X } from "lucide-react";
import { apiFetch } from "../api/client";
import { PlatformBadge } from "../components/PlatformIcons";
import { Skeleton } from "../components/Skeleton";
import { useAuth } from "../context/AuthContext";
import type { ConnectedAccount } from "../types/api";

interface MemberItem {
  user_id: string;
  email: string;
  full_name: string;
  role: string;
}

interface SyncJobResponse {
  id: string;
  account_id: string | null;
  status: string;
  records_synced: number;
  error_message: string | null;
}

export function SettingsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const qc = useQueryClient();

  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"executive" | "viewer" | "admin">("viewer");

  const [syncNotice, setSyncNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const { data: accounts = [], isLoading: accountsLoading } = useQuery<ConnectedAccount[]>({
    queryKey: ["accounts"],
    queryFn: () => apiFetch<ConnectedAccount[]>("/api/v1/accounts"),
  });

  const { data: members = [], isLoading: membersLoading } = useQuery<MemberItem[]>({
    queryKey: ["members"],
    queryFn: () => apiFetch<MemberItem[]>("/api/v1/workspaces/members"),
  });

  const syncMutation = useMutation({
    mutationFn: (accountId: string) =>
      apiFetch<SyncJobResponse>(`/api/v1/accounts/${accountId}/sync`, {
        method: "POST",
      }),
    onMutate: (accountId) => {
      setSyncingId(accountId);
      setSyncNotice(null);
    },
    onSuccess: (res) => {
      setSyncNotice({
        type: res.status === "failed" ? "error" : "success",
        text:
          res.status === "failed"
            ? res.error_message || "Account sync failed."
            : `Sync completed: ${res.records_synced.toLocaleString()} records processed.`,
      });
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      void qc.invalidateQueries({ queryKey: ["overview"] });
      void qc.invalidateQueries({ queryKey: ["posts"] });
      void qc.invalidateQueries({ queryKey: ["top-posts"] });
    },
    onError: (err: Error) => {
      setSyncNotice({
        type: "error",
        text: err.message || "Unable to sync account.",
      });
    },
    onSettled: () => {
      setSyncingId(null);
    },
  });

  const addMemberMutation = useMutation({
    mutationFn: () =>
      apiFetch<MemberItem>("/api/v1/workspaces/members", {
        method: "POST",
        body: JSON.stringify({ email, full_name: fullName, password, role }),
      }),
    onSuccess: () => {
      setEmail("");
      setFullName("");
      setPassword("");
      void qc.invalidateQueries({ queryKey: ["members"] });
    },
  });

  const onAddMember = (e: FormEvent) => {
    e.preventDefault();
    addMemberMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Workspace Settings
        </h1>
        <p className="mt-0.5 text-xs text-slate-400">
          Manage connected social/GA4 accounts and internal team access
        </p>
      </div>

      {/* Connected Accounts */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Connected Accounts ({accounts.length})
          </h3>
          {!isAdmin && (
            <span className="text-[11px] text-slate-400">
              Admin role required to trigger sync
            </span>
          )}
        </div>

        {syncNotice && (
          <div
            className={`mb-4 flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs ${
              syncNotice.type === "success"
                ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            <span>{syncNotice.text}</span>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              aria-label="Dismiss sync notice"
              className="rounded p-0.5 hover:bg-black/5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="space-y-2.5">
          {accountsLoading ? (
            [1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-[#FAFBFD] px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <Skeleton className="h-7 w-7 rounded-lg" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-40" />
                    <Skeleton className="h-2.5 w-28" />
                  </div>
                </div>
                <Skeleton className="h-7 w-20 rounded-xl" />
              </div>
            ))
          ) : accounts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
              No external accounts connected yet.
            </p>
          ) : (
            accounts.map((acc) => {
              const isRowSyncing = syncingId === acc.id && syncMutation.isPending;
              const badgeColor =
                acc.status === "connected"
                  ? "bg-emerald-50 text-emerald-700"
                  : acc.status === "expired"
                  ? "bg-amber-50 text-amber-700"
                  : "bg-rose-50 text-rose-700";
              return (
                <div
                  key={acc.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-[#FAFBFD] px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <PlatformBadge platform={acc.platform} />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {acc.display_name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${badgeColor}`}
                        >
                          {acc.status}
                        </span>
                      </div>
                      <div className="text-[11px] capitalize text-slate-400">
                        {acc.platform} ·{" "}
                        {acc.last_synced_at
                          ? `Last synced ${new Date(acc.last_synced_at).toLocaleString()}`
                          : "Never synced"}
                      </div>
                      {acc.sync_error && (
                        <div className="mt-0.5 text-[11px] text-rose-600">
                          {acc.sync_error}
                        </div>
                      )}
                    </div>
                  </div>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => syncMutation.mutate(acc.id)}
                      disabled={syncMutation.isPending}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:border-[#5B5CE6] hover:text-[#5B5CE6] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isRowSyncing ? "animate-spin" : ""}`}
                      />
                      {isRowSyncing ? "Syncing..." : "Sync Now"}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Team Members */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <h3 className="mb-4 text-sm font-semibold text-slate-900">
          Workspace Members ({members.length})
        </h3>

        <div className="mb-5 space-y-2">
          {membersLoading ? (
            [1, 2].map((i) => (
              <div
                key={i}
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-[#FAFBFD] px-4 py-2.5"
              >
                <div className="flex items-center gap-2">
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-3 w-36" />
                </div>
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
            ))
          ) : members.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">
              No members found.
            </p>
          ) : (
            members.map((m) => (
              <div
                key={m.user_id}
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-[#FAFBFD] px-4 py-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">{m.full_name}</span>
                  <span className="ml-2 text-slate-400">{m.email}</span>
                </div>
                <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#5B5CE6]">
                  {m.role}
                </span>
              </div>
            ))
          )}
        </div>

        {isAdmin && (
          <form onSubmit={onAddMember} className="border-t border-slate-100 pt-4">
            <h4 className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-700">
              <UserPlus className="h-4 w-4 text-[#5B5CE6]" />
              Add Internal Team Member
            </h4>
            <div className="grid gap-3 md:grid-cols-5">
              <input
                type="text"
                required
                placeholder="Full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
              />
              <input
                type="email"
                required
                placeholder="Work email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Temp password (8+ chars)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
              />
              <select
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as "executive" | "viewer" | "admin")
                }
                aria-label="Member role"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
              >
                <option value="viewer">Viewer</option>
                <option value="executive">Executive</option>
                <option value="admin">Admin</option>
              </select>
              <button
                type="submit"
                disabled={addMemberMutation.isPending}
                className="rounded-xl bg-[#5B5CE6] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#4B4CD6] disabled:opacity-50"
              >
                {addMemberMutation.isPending ? "Adding..." : "Add Member"}
              </button>
            </div>
            {addMemberMutation.isError && (
              <p className="mt-2 text-xs text-rose-600">
                {(addMemberMutation.error as Error).message}
              </p>
            )}
            {addMemberMutation.isSuccess && (
              <p className="mt-2 text-xs text-emerald-600">
                Team member added to workspace.
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
