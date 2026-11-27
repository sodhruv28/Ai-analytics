import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export function LoginPage() {
  const { user, login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "bootstrap">("login");
  const [email, setEmail] = useState(import.meta.env.DEV ? "admin@company.com" : "");
  const [password, setPassword] = useState(import.meta.env.DEV ? "AdminPassword123!" : "");
  const [fullName, setFullName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("Our Company");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register({
          email,
          full_name: fullName,
          password,
          workspace_name: workspaceName,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F6FA] px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-lg shadow-slate-200/50">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#5B5CE6] text-lg font-bold text-white">
            S
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">InsightPulse BI</h1>
            <p className="text-xs text-slate-400">Company Social, Website &amp; Excel AI Assistant</p>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs">
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`rounded-lg py-2 font-medium transition-colors ${
              mode === "login" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode("bootstrap")}
            className={`rounded-lg py-2 font-medium transition-colors ${
              mode === "bootstrap" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
            }`}
          >
            First-Time Setup
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "bootstrap" && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Full Name</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#5B5CE6] focus:bg-white focus:outline-none"
                  placeholder="Dhruv Solanki"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Company Name</label>
                <input
                  required
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#5B5CE6] focus:bg-white focus:outline-none"
                />
              </div>
            </>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#5B5CE6] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#5B5CE6] focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-[#5B5CE6] py-2.5 text-sm font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
          >
            {submitting ? "Please wait..." : mode === "login" ? "Sign In" : "Create Company Admin"}
          </button>
        </form>

        {import.meta.env.DEV && mode === "login" && (
          <p className="mt-4 text-center text-xs text-slate-400">
            Dev seeded credentials pre-filled for local testing.
          </p>
        )}
      </div>
    </div>
  );
}
