import { useState } from "react";
import { Navigate } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import { FoundersKeyLogo } from "../components/FoundersKeyLogo";
import { useAuth } from "../context/AuthContext";
import { getCachedBranding } from "../utils/brandTheme";

const DEMO_EMAIL = "admin@company.com";
const DEMO_PASSWORD = "AdminPassword123!";

export function LoginPage() {
  const { user, login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "bootstrap">("login");
  const [email, setEmail] = useState(import.meta.env.DEV ? DEMO_EMAIL : "");
  const [password, setPassword] = useState(import.meta.env.DEV ? DEMO_PASSWORD : "");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("Our Company");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const cachedBranding = getCachedBranding();
  const brandTitle = cachedBranding?.brand_name || "Founders Key";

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

  async function handleDemoLogin() {
    setError(null);
    setDemoLoading(true);
    try {
      await login(DEMO_EMAIL, DEMO_PASSWORD);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Demo account is unavailable. Use Sign In or First-Time Setup."
      );
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#F5F6FA] px-4 py-10 text-slate-900">
      {/* Subtle Ambient Background Accent */}
      <div
        className="pointer-events-none absolute -top-32 left-1/2 h-96 w-[640px] -translate-x-1/2 rounded-full blur-3xl"
        style={{ backgroundColor: "var(--brand-ring)" }}
      />

      <div className="relative z-10 w-full max-w-[420px]">
        {/* Brand Header */}
        <div className="mb-6 flex flex-col items-center text-center">
          {cachedBranding?.logo_data_url ? (
            <>
              <div className="mb-3">
                <img
                  src={cachedBranding.logo_data_url}
                  alt={brandTitle}
                  className="h-12 w-12 rounded-2xl bg-white object-contain p-1 shadow-md ring-1 ring-slate-200/80"
                />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">{brandTitle}</h1>
            </>
          ) : (
            <div className="mb-2">
              <FoundersKeyLogo variant="full" size="lg" />
              <h1 className="sr-only">{brandTitle}</h1>
            </div>
          )}
          <p className="mt-1 text-xs text-slate-400">
            Turn metrics into clear moves.
          </p>
        </div>

        {/* Auth Card */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xl shadow-slate-200/50 sm:p-7">
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`rounded-lg py-2 font-semibold transition ${
                mode === "login"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("bootstrap");
                setError(null);
              }}
              className={`rounded-lg py-2 font-semibold transition ${
                mode === "bootstrap"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              First-Time Setup
            </button>
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "bootstrap" && (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Dhruv Solanki"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-sm text-slate-900 transition focus:border-[#5B5CE6] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#5B5CE6]/10"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    Company Name
                  </label>
                  <div className="relative">
                    <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      required
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      placeholder="Our Company"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-sm text-slate-900 transition focus:border-[#5B5CE6] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#5B5CE6]/10"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Work Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-sm text-slate-900 transition focus:border-[#5B5CE6] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#5B5CE6]/10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-10 text-sm text-slate-900 transition focus:border-[#5B5CE6] focus:bg-white focus:outline-none focus:ring-4 focus:ring-[#5B5CE6]/10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || demoLoading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B5CE6] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#4B4CD6] disabled:opacity-50"
            >
              <span>
                {submitting
                  ? "Signing in..."
                  : mode === "login"
                  ? "Sign In"
                  : "Create Company Admin"}
              </span>
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </button>
          </form>

          {mode === "login" && (
            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-100" />
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  or
                </span>
                <div className="h-px flex-1 bg-slate-100" />
              </div>

              <button
                type="button"
                onClick={handleDemoLogin}
                disabled={submitting || demoLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-[#FAFBFD] py-2.5 text-xs font-semibold text-slate-700 transition hover:border-[#5B5CE6] hover:bg-[#EEF0FF] hover:text-[#5B5CE6] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#5B5CE6]" />
                <span>
                  {demoLoading ? "Opening demo account..." : "Continue with DEMO account"}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
