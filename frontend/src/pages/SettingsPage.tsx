import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, UserPlus } from "lucide-react";
import { apiFetch } from "../api/client";
import { PlatformBadge } from "../components/PlatformIcons";
import { useAuth } from "../context/AuthContext";
import type { ConnectedAccount } from "../types/api";

export function SettingsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [memberEmail, setMemberEmail] = useState("");
  const [memberName, setMemberName] = useState("");
  const [memberPassword, setMemberPassword] = useState("");
  const [memberRole, setMemberRole] = useState<"executive" | "viewer" | "admin">("executive");
  const [msg, setMsg] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: ["connected-accounts"],
    queryFn: () => apiFetch<ConnectedAccount[]>("/api/v1/accounts"),
  });

  const membersQuery = useQuery({
    queryKey: ["workspace-members"],
    queryFn: () =>
      apiFetch<Array<{ user_id: string; email: string; full_name: string; role: string }>>(
        "/api/v1/workspaces/members"
      ),
  });

  const syncMutation = useMutation({
    mutationFn: (accountId: string) =>
      apiFetch(`/api/v1/accounts/${accountId}/sync`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["connected-accounts"] });
    },
  });

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await apiFetch("/api/v1/workspaces/members", {
        method: "POST",
        body: JSON.stringify({
          email: memberEmail,
          full_name: memberName,
          password: memberPassword,
          role: memberRole,
        }),
      });
      setMemberEmail("");
      setMemberName("");
      setMemberPassword("");
      setMsg("Team member added.");
      await queryClient.invalidateQueries({ queryKey: ["workspace-members"] });
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to add member");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Workspace Settings &amp; Accounts</h1>
        <p className="text-xs text-slate-400">
          Manage connected company platforms and internal team access
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Connected Accounts</h2>
        <div className="space-y-2.5">
          {(accountsQuery.data ?? []).map((acc) => (
            <div
              key={acc.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5"
            >
              <div className="flex items-center gap-3">
                <PlatformBadge platform={acc.platform} />
                <div>
                  <div className="text-sm font-semibold text-slate-800">{acc.display_name}</div>
                  <div className="text-xs text-slate-400">
                    Status: <span className="font-medium text-emerald-600">{acc.status}</span> · Last synced:{" "}
                    {acc.last_synced_at ? new Date(acc.last_synced_at).toLocaleString() : "Never"}
                  </div>
                  {acc.sync_error && <div className="mt-1 text-xs text-rose-600">{acc.sync_error}</div>}
                </div>
              </div>
              {user?.role === "admin" && (
                <button
                  onClick={() => syncMutation.mutate(acc.id)}
                  disabled={syncMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Sync Now
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Internal Team Members</h2>
          <div className="space-y-2">
            {(membersQuery.data ?? []).map((m) => (
              <div
                key={m.user_id}
                className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-800">{m.full_name}</div>
                  <div className="text-slate-400">{m.email}</div>
                </div>
                <span className="rounded-lg bg-[#EEF0FF] px-2.5 py-0.5 font-semibold uppercase text-[#4F46E5]">
                  {m.role}
                </span>
              </div>
            ))}
          </div>
        </div>

        {user?.role === "admin" && (
          <form
            onSubmit={handleAddMember}
            className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <UserPlus className="h-4 w-4 text-[#5B5CE6]" />
              Add Internal Team Member
            </div>
            <input
              required
              placeholder="Full name"
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
            />
            <input
              type="email"
              required
              placeholder="Email"
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Temporary password"
              value={memberPassword}
              onChange={(e) => setMemberPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
            />
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as "executive" | "viewer" | "admin")}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900"
            >
              <option value="executive">Executive (Read + AI Chat)</option>
              <option value="viewer">Viewer</option>
              <option value="admin">Admin</option>
            </select>
            {msg && <p className="text-xs font-medium text-[#4F46E5]">{msg}</p>}
            <button
              type="submit"
              className="w-full rounded-xl bg-[#5B5CE6] py-2 text-sm font-semibold text-white hover:bg-[#4F46E5]"
            >
              Add Member
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
