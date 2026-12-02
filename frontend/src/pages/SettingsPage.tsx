import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ImageUp,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { apiFetch } from "../api/client";
import { PlatformBadge } from "../components/PlatformIcons";
import { Skeleton } from "../components/Skeleton";
import { FoundersKeyLogo } from "../components/FoundersKeyLogo";
import { useAuth } from "../context/AuthContext";
import type { ConnectedAccount, WorkspaceBranding } from "../types/api";
import {
  DEFAULT_BRAND_COLOR,
  applyBrandTheme,
  extractLogoAndTheme,
} from "../utils/brandTheme";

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

interface OAuthProvidersStatus {
  meta: boolean;
  google: boolean;
  youtube: boolean;
  linkedin: boolean;
}

type ConnectPlatform = "instagram" | "facebook" | "linkedin" | "youtube" | "ga4";

const PLATFORM_HELP: Record<
  ConnectPlatform,
  {
    label: string;
    idLabel: string;
    idPlaceholder: string;
    namePlaceholder: string;
    tokenLabel: string;
    portalLabel: string;
    portalUrl: string;
    steps: string[];
  }
> = {
  instagram: {
    label: "Instagram",
    idLabel: "Instagram Business Account ID",
    idPlaceholder: "e.g. 17841405793187218",
    namePlaceholder: "e.g. @company_official",
    tokenLabel: "Meta Graph API Access Token",
    portalLabel: "Open Meta Graph API Explorer",
    portalUrl: "https://developers.facebook.com/tools/explorer/",
    steps: [
      "Switch your Instagram to a Business/Creator account and link it to a Facebook Page.",
      "Open Meta Graph API Explorer, select your App, and generate a User/Page token with instagram_basic, instagram_manage_insights, and pages_show_list.",
      "Run GET /me/accounts?fields=instagram_business_account,name in the Explorer to copy the numeric instagram_business_account.id.",
    ],
  },
  facebook: {
    label: "Facebook",
    idLabel: "Facebook Page ID",
    idPlaceholder: "e.g. 104259182741002",
    namePlaceholder: "e.g. Company Facebook Page",
    tokenLabel: "Facebook Page Access Token",
    portalLabel: "Open Meta Graph API Explorer",
    portalUrl: "https://developers.facebook.com/tools/explorer/",
    steps: [
      "Open your Facebook Page → About → Page Transparency (or run GET /me/accounts in Graph Explorer) to copy your numeric Page ID.",
      "In Meta Graph API Explorer, select your App and grant pages_show_list & pages_read_engagement.",
      "Switch the User or Page dropdown to your Page and copy the Page Access Token.",
    ],
  },
  linkedin: {
    label: "LinkedIn",
    idLabel: "LinkedIn Organization ID (or URN)",
    idPlaceholder: "e.g. 98765432 or urn:li:organization:98765432",
    namePlaceholder: "e.g. Company LinkedIn",
    tokenLabel: "LinkedIn OAuth Access Token",
    portalLabel: "Open LinkedIn Developer Portal",
    portalUrl: "https://www.linkedin.com/developers/apps",
    steps: [
      "Open your LinkedIn Company Page as Admin — the number in the URL (/company/12345678/admin/) is your Organization ID.",
      "In LinkedIn Developers → Your App → Products, request the Community Management API product.",
      "Generate a 3-legged OAuth access token with rw_organization_admin & r_organization_social scopes.",
    ],
  },
  youtube: {
    label: "YouTube",
    idLabel: "YouTube Channel ID",
    idPlaceholder: "e.g. UCxxxxxxxxxxxxxxxxxxxxxx",
    namePlaceholder: "e.g. Company YouTube Channel",
    tokenLabel: "Google OAuth Access Token",
    portalLabel: "Open Google OAuth Playground",
    portalUrl: "https://developers.google.com/oauthplayground/",
    steps: [
      "Open YouTube Studio → Settings → Channel → Advanced settings (or your channel URL /channel/UC...) to copy your Channel ID starting with UC.",
      "Enable YouTube Data API v3 in Google Cloud Console (or use 1-Click OAuth on Settings when GOOGLE_CLIENT_ID is set).",
      "In OAuth 2.0 Playground, authorize https://www.googleapis.com/auth/youtube.readonly and paste the Access Token (+ optional Refresh Token).",
    ],
  },
  ga4: {
    label: "Google Analytics 4",
    idLabel: "GA4 Property ID",
    idPlaceholder: "e.g. 345678901",
    namePlaceholder: "e.g. Company Website GA4",
    tokenLabel: "Google OAuth Access Token",
    portalLabel: "Open Google OAuth Playground",
    portalUrl: "https://developers.google.com/oauthplayground/",
    steps: [
      "In Google Analytics (analytics.google.com) → Admin → Property Settings → Property Details, copy the numeric Property ID.",
      "Enable Google Analytics Data API in Google Cloud Console for your OAuth client.",
      "In OAuth 2.0 Playground, authorize https://www.googleapis.com/auth/analytics.readonly and copy the Access Token (and optional Refresh Token).",
    ],
  },
};

export function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const isAdmin = user?.role === "admin";
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // Workspace Branding State
  const [brandName, setBrandName] = useState(user?.branding?.brand_name || "");
  const [brandLogo, setBrandLogo] = useState<string | null>(
    user?.branding?.logo_data_url || null
  );
  const [brandColor, setBrandColor] = useState(
    user?.branding?.primary_color || DEFAULT_BRAND_COLOR
  );
  const [extractedPalette, setExtractedPalette] = useState<string[]>([]);
  const [brandNotice, setBrandNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    setBrandName(user?.branding?.brand_name || "");
    setBrandLogo(user?.branding?.logo_data_url || null);
    setBrandColor(user?.branding?.primary_color || DEFAULT_BRAND_COLOR);
  }, [user?.branding]);

  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"executive" | "viewer" | "admin">("viewer");

  const [syncNotice, setSyncNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Connect Account Modal State
  const [connectOpen, setConnectOpen] = useState(false);
  const [connPlatform, setConnPlatform] = useState<ConnectPlatform>("instagram");
  const [connExternalId, setConnExternalId] = useState("");
  const [connDisplayName, setConnDisplayName] = useState("");
  const [connAccessToken, setConnAccessToken] = useState("");
  const [connRefreshToken, setConnRefreshToken] = useState("");
  const [showConnToken, setShowConnToken] = useState(false);
  const [syncOnConnect, setSyncOnConnect] = useState(true);

  useEffect(() => {
    if (!connectOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConnectOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [connectOpen]);

  const { data: accounts = [], isLoading: accountsLoading } = useQuery<ConnectedAccount[]>({
    queryKey: ["accounts"],
    queryFn: () => apiFetch<ConnectedAccount[]>("/api/v1/accounts"),
  });

  const { data: oauthProviders } = useQuery<OAuthProvidersStatus>({
    queryKey: ["oauth-providers"],
    queryFn: () => apiFetch<OAuthProvidersStatus>("/api/v1/accounts/oauth/providers"),
  });

  const { data: members = [], isLoading: membersLoading } = useQuery<MemberItem[]>({
    queryKey: ["members"],
    queryFn: () => apiFetch<MemberItem[]>("/api/v1/workspaces/members"),
  });

  const invalidateAnalytics = () => {
    void qc.invalidateQueries({ queryKey: ["accounts"] });
    void qc.invalidateQueries({ queryKey: ["overview"] });
    void qc.invalidateQueries({ queryKey: ["posts"] });
    void qc.invalidateQueries({ queryKey: ["top-posts"] });
    void qc.invalidateQueries({ queryKey: ["website"] });
  };

  // Surface OAuth redirect feedback when returning from Meta / Google / LinkedIn.
  useEffect(() => {
    const connectedProvider = searchParams.get("oauth_connected");
    const count = searchParams.get("count");
    const oauthErr = searchParams.get("oauth_error");
    if (connectedProvider) {
      setSyncNotice({
        type: "success",
        text: `Connected ${count || "1"} account(s) via ${connectedProvider.toUpperCase()} OAuth. Click Sync Now to pull latest metrics.`,
      });
      invalidateAnalytics();
      setSearchParams({}, { replace: true });
    } else if (oauthErr) {
      setSyncNotice({
        type: "error",
        text: oauthErr,
      });
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const oauthStartMutation = useMutation({
    mutationFn: (provider: "meta" | "google" | "youtube" | "linkedin") => {
      const origin = encodeURIComponent(window.location.origin);
      return apiFetch<{ authorization_url: string }>(
        `/api/v1/accounts/oauth/${provider}/start?origin=${origin}`
      );
    },
    onSuccess: (res) => {
      window.location.href = res.authorization_url;
    },
    onError: (err: Error) => {
      setSyncNotice({
        type: "error",
        text: err.message || "Unable to start OAuth flow.",
      });
    },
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
      invalidateAnalytics();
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

  const connectMutation = useMutation({
    mutationFn: async () => {
      const account = await apiFetch<ConnectedAccount>("/api/v1/accounts", {
        method: "POST",
        body: JSON.stringify({
          platform: connPlatform,
          external_account_id: connExternalId.trim(),
          display_name:
            connDisplayName.trim() || `${PLATFORM_HELP[connPlatform].label} Account`,
          access_token: connAccessToken.trim(),
          refresh_token: connRefreshToken.trim(),
        }),
      });
      if (!syncOnConnect) {
        return { account, syncJob: null as SyncJobResponse | null };
      }
      try {
        const syncJob = await apiFetch<SyncJobResponse>(
          `/api/v1/accounts/${account.id}/sync`,
          { method: "POST" }
        );
        return { account, syncJob };
      } catch (err) {
        return {
          account,
          syncJob: {
            id: "",
            account_id: account.id,
            status: "failed",
            records_synced: 0,
            error_message:
              err instanceof Error ? err.message : "Initial sync failed",
          },
        };
      }
    },
    onSuccess: ({ account, syncJob }) => {
      setConnectOpen(false);
      setConnExternalId("");
      setConnDisplayName("");
      setConnAccessToken("");
      setConnRefreshToken("");
      if (!syncJob) {
        setSyncNotice({
          type: "success",
          text: `Connected ${account.display_name}. Click Sync Now when ready to pull metrics.`,
        });
      } else if (syncJob.status === "failed") {
        setSyncNotice({
          type: "error",
          text: `Connected ${account.display_name}, but initial sync returned: ${
            syncJob.error_message || "Sync failed"
          }`,
        });
      } else {
        setSyncNotice({
          type: "success",
          text: `Connected ${account.display_name} and synced ${syncJob.records_synced.toLocaleString()} records.`,
        });
      }
      invalidateAnalytics();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (accountId: string) =>
      apiFetch<void>(`/api/v1/accounts/${accountId}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      setSyncNotice({
        type: "success",
        text: "Account disconnected from workspace.",
      });
      invalidateAnalytics();
    },
    onError: (err: Error) => {
      setConfirmDeleteId(null);
      setSyncNotice({
        type: "error",
        text: err.message || "Unable to disconnect account.",
      });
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

  const onConnectSubmit = (e: FormEvent) => {
    e.preventDefault();
    connectMutation.mutate();
  };

  const saveBrandingMutation = useMutation({
    mutationFn: () =>
      apiFetch<WorkspaceBranding>("/api/v1/workspaces/branding", {
        method: "PATCH",
        body: JSON.stringify({
          brand_name: brandName.trim() || null,
          logo_data_url: brandLogo,
          primary_color: brandColor,
        }),
      }),
    onSuccess: async (saved) => {
      applyBrandTheme(saved, true);
      await refreshUser();
      setBrandNotice({
        type: "success",
        text: "Company logo and theme colors saved for your workspace.",
      });
    },
    onError: (err: Error) => {
      setBrandNotice({
        type: "error",
        text: err.message || "Unable to save workspace branding.",
      });
    },
  });

  const resetBrandingMutation = useMutation({
    mutationFn: () =>
      apiFetch<WorkspaceBranding>("/api/v1/workspaces/branding", {
        method: "DELETE",
      }),
    onSuccess: async (resetVal) => {
      setBrandName("");
      setBrandLogo(null);
      setBrandColor(resetVal.primary_color);
      setExtractedPalette([]);
      applyBrandTheme(null, true);
      await refreshUser();
      setBrandNotice({
        type: "success",
        text: "Workspace branding reset to Founders Key default.",
      });
    },
    onError: (err: Error) => {
      setBrandNotice({
        type: "error",
        text: err.message || "Unable to reset branding.",
      });
    },
  });

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBrandNotice(null);
    try {
      const { dataUrl, primaryColor, palette } = await extractLogoAndTheme(file);
      setBrandLogo(dataUrl);
      setBrandColor(primaryColor);
      setExtractedPalette(palette);
      // Immediately preview the matched theme color across buttons, nav, and charts.
      applyBrandTheme(
        {
          brand_name: brandName.trim() || null,
          logo_data_url: dataUrl,
          primary_color: primaryColor,
        },
        false
      );
    } catch (err) {
      setBrandNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Could not process logo file.",
      });
    } finally {
      e.target.value = "";
    }
  };

  const handleColorPick = (hex: string) => {
    setBrandColor(hex);
    applyBrandTheme(
      {
        brand_name: brandName.trim() || null,
        logo_data_url: brandLogo,
        primary_color: hex,
      },
      false
    );
  };

  const activeGuide = PLATFORM_HELP[connPlatform];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">
          Workspace Settings
        </h1>
        <p className="mt-0.5 text-xs text-slate-400">
          Customize company branding, connect social/GA4 accounts, and manage team access
        </p>
      </div>

      {/* Workspace Branding & Dynamic Logo Theme */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-[#5B5CE6]" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Company Branding &amp; Theme
              </h3>
              <p className="text-[11px] text-slate-400">
                Upload your company logo—buttons, active tabs, and primary chart colors automatically adapt to match
              </p>
            </div>
          </div>
          {!isAdmin && (
            <span className="text-[11px] text-slate-400">
              Admin role required to update branding
            </span>
          )}
        </div>

        {brandNotice && (
          <div
            className={`mb-4 flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs ${
              brandNotice.type === "success"
                ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            <span>{brandNotice.text}</span>
            <button
              type="button"
              onClick={() => setBrandNotice(null)}
              aria-label="Dismiss branding notice"
              className="rounded p-0.5 hover:bg-black/5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-[#FAFBFD] p-1.5">
              {brandLogo ? (
                <img
                  src={brandLogo}
                  alt="Company logo preview"
                  className="h-full w-full object-contain"
                />
              ) : (
                <FoundersKeyLogo size="lg" />
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-[#5B5CE6] hover:text-[#5B5CE6] ${
                    !isAdmin ? "pointer-events-none opacity-50" : ""
                  }`}
                >
                  <ImageUp className="h-3.5 w-3.5" />
                  <span>{brandLogo ? "Change Logo" : "Upload Logo"}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    disabled={!isAdmin}
                    onChange={handleLogoUpload}
                    className="hidden"
                  />
                </label>

                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-[#FAFBFD] px-2.5 py-1.5">
                  <input
                    type="color"
                    value={brandColor}
                    disabled={!isAdmin}
                    onChange={(e) => handleColorPick(e.target.value)}
                    aria-label="Theme primary color"
                    className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0 disabled:cursor-not-allowed"
                  />
                  <span className="font-mono text-[11px] font-medium text-slate-600">
                    {brandColor}
                  </span>
                </div>
              </div>

              {extractedPalette.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                  <span>Detected from logo:</span>
                  {extractedPalette.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      disabled={!isAdmin}
                      onClick={() => handleColorPick(hex)}
                      title={`Use ${hex}`}
                      aria-label={`Use extracted color ${hex}`}
                      className={`h-5 w-5 rounded-full border-2 transition ${
                        brandColor.toUpperCase() === hex.toUpperCase()
                          ? "scale-110 border-slate-900"
                          : "border-white shadow-xs hover:scale-105"
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Display Brand Name
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Founders Key (or your company)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6] disabled:bg-slate-50 sm:w-48"
              />
            </div>

            {isAdmin && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => saveBrandingMutation.mutate()}
                  disabled={saveBrandingMutation.isPending}
                  className="rounded-xl bg-[#5B5CE6] px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#4B4CD6] disabled:opacity-50"
                >
                  {saveBrandingMutation.isPending ? "Saving..." : "Save Theme"}
                </button>
                {(user?.branding?.logo_data_url ||
                  user?.branding?.brand_name ||
                  brandColor !== DEFAULT_BRAND_COLOR) && (
                  <button
                    type="button"
                    onClick={() => resetBrandingMutation.mutate()}
                    disabled={resetBrandingMutation.isPending}
                    title="Reset to Founders Key default"
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Connected Accounts */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Connected Accounts ({accounts.length})
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              No live API keys yet?{" "}
              <Link to="/excel" className="font-medium text-[#5B5CE6] hover:underline">
                Upload Excel or CSV exports in Excel Hub
              </Link>
              .
            </p>
          </div>
          {isAdmin ? (
            <button
              type="button"
              onClick={() => {
                connectMutation.reset();
                setConnectOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#5B5CE6] px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#4B4CD6]"
            >
              <Plus className="h-3.5 w-3.5" />
              Connect Account
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">
              Admin role required to connect or sync accounts
            </span>
          )}
        </div>

        {isAdmin && (
          <div className="mb-4 rounded-xl border border-slate-100 bg-[#FAFBFD] p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                1-Click OAuth Connect
              </span>
              <span className="text-[11px] text-slate-400">
                Sign in with your company account (or use Connect Account for manual tokens)
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={oauthStartMutation.isPending}
                onClick={() => oauthStartMutation.mutate("meta")}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-[#5B5CE6] hover:text-[#5B5CE6] disabled:opacity-50"
              >
                <PlatformBadge platform="instagram" size="sm" />
                <PlatformBadge platform="facebook" size="sm" />
                <span>Meta (Instagram &amp; Facebook)</span>
                {oauthProviders && !oauthProviders.meta && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                    Setup keys
                  </span>
                )}
              </button>

              <button
                type="button"
                disabled={oauthStartMutation.isPending}
                onClick={() => oauthStartMutation.mutate("linkedin")}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-[#5B5CE6] hover:text-[#5B5CE6] disabled:opacity-50"
              >
                <PlatformBadge platform="linkedin" size="sm" />
                <span>LinkedIn Company Page</span>
                {oauthProviders && !oauthProviders.linkedin && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                    Setup keys
                  </span>
                )}
              </button>

              <button
                type="button"
                disabled={oauthStartMutation.isPending}
                onClick={() => oauthStartMutation.mutate("google")}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-[#5B5CE6] hover:text-[#5B5CE6] disabled:opacity-50"
              >
                <PlatformBadge platform="ga4" size="sm" />
                <span>Google Analytics 4</span>
                {oauthProviders && !oauthProviders.google && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                    Setup keys
                  </span>
                )}
              </button>

              <button
                type="button"
                disabled={oauthStartMutation.isPending}
                onClick={() => oauthStartMutation.mutate("youtube")}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-[#5B5CE6] hover:text-[#5B5CE6] disabled:opacity-50"
              >
                <PlatformBadge platform="youtube" size="sm" />
                <span>YouTube Channel</span>
                {oauthProviders && !oauthProviders.youtube && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                    Setup keys
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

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
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center">
              <p className="text-xs font-medium text-slate-500">
                No external accounts connected yet.
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Click Connect Account above to add Instagram, Facebook, LinkedIn, YouTube, or GA4, or{" "}
                <Link to="/excel" className="font-medium text-[#5B5CE6] hover:underline">
                  upload a spreadsheet
                </Link>
                .
              </p>
            </div>
          ) : (
            accounts.map((acc) => {
              const isRowSyncing = syncingId === acc.id && syncMutation.isPending;
              const isConfirmingDelete = confirmDeleteId === acc.id;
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
                        {acc.platform} · ID: {acc.external_account_id} ·{" "}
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
                    <div className="flex items-center gap-2">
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

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => deleteMutation.mutate(acc.id)}
                            disabled={deleteMutation.isPending}
                            className="rounded-xl bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            {deleteMutation.isPending ? "Removing..." : "Confirm"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(acc.id)}
                          title="Disconnect account"
                          aria-label={`Disconnect ${acc.display_name}`}
                          className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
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
          <form
            onSubmit={onAddMember}
            autoComplete="off"
            className="border-t border-slate-100 pt-4"
          >
            <h4 className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-700">
              <UserPlus className="h-4 w-4 text-[#5B5CE6]" />
              Add Internal Team Member
            </h4>
            <div className="grid gap-3 md:grid-cols-5">
              <input
                type="text"
                name="member_full_name"
                autoComplete="off"
                required
                placeholder="Full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
              />
              <input
                type="email"
                name="member_email"
                autoComplete="off"
                required
                placeholder="Work email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
              />
              <input
                type="password"
                name="member_temp_password"
                autoComplete="new-password"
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

      {/* Connect Account Modal */}
      {connectOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
          onClick={() => setConnectOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Connect social or GA4 account"
            className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Connect Social or GA4 Account
                </h3>
                <p className="text-[11px] text-slate-400">
                  Tokens are encrypted at rest with Fernet before saving
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConnectOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={onConnectSubmit}
              autoComplete="off"
              className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5"
            >
              {/* Platform Selector */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Platform
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(
                    ["instagram", "facebook", "linkedin", "youtube", "ga4"] as ConnectPlatform[]
                  ).map(
                    (plat) => {
                      const active = connPlatform === plat;
                      return (
                        <button
                          key={plat}
                          type="button"
                          onClick={() => {
                            setConnPlatform(plat);
                            connectMutation.reset();
                          }}
                          className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                            active
                              ? "border-[#5B5CE6] bg-[#EEF0FF] text-[#5B5CE6]"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          <PlatformBadge platform={plat} size="sm" />
                          <span>{PLATFORM_HELP[plat].label}</span>
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {/* Platform Guide Steps */}
              <div className="rounded-xl border border-indigo-100 bg-[#F8F9FF] px-3.5 py-3 text-[11px] leading-relaxed text-slate-600">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">
                    Where to get {activeGuide.label} details
                  </span>
                  <a
                    href={activeGuide.portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#5B5CE6] hover:underline"
                  >
                    {activeGuide.portalLabel}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <ol className="list-decimal space-y-1 pl-4">
                  {activeGuide.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {activeGuide.idLabel}
                </label>
                <input
                  type="text"
                  name="connector_external_id"
                  autoComplete="off"
                  required
                  value={connExternalId}
                  onChange={(e) => setConnExternalId(e.target.value)}
                  placeholder={activeGuide.idPlaceholder}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Display Name
                </label>
                <input
                  type="text"
                  name="connector_display_name"
                  autoComplete="off"
                  required
                  value={connDisplayName}
                  onChange={(e) => setConnDisplayName(e.target.value)}
                  placeholder={activeGuide.namePlaceholder}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {activeGuide.tokenLabel}
                </label>
                <div className="relative">
                  <input
                    type={showConnToken ? "text" : "password"}
                    name="connector_api_token"
                    autoComplete="new-password"
                    required
                    value={connAccessToken}
                    onChange={(e) => setConnAccessToken(e.target.value)}
                    placeholder="Paste API / OAuth access token"
                    className="w-full rounded-xl border border-slate-200 py-2 pl-3 pr-9 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConnToken((v) => !v)}
                    aria-label={showConnToken ? "Hide token" : "Show token"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showConnToken ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Refresh Token <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  type="password"
                  name="connector_refresh_token"
                  autoComplete="new-password"
                  value={connRefreshToken}
                  onChange={(e) => setConnRefreshToken(e.target.value)}
                  placeholder="Optional OAuth refresh token"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#5B5CE6]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={syncOnConnect}
                  onChange={(e) => setSyncOnConnect(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#5B5CE6] focus:ring-[#5B5CE6]"
                />
                <span>Sync metrics immediately after connecting</span>
              </label>

              {connectMutation.isError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {(connectMutation.error as Error).message}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <Link
                  to="/excel"
                  onClick={() => setConnectOpen(false)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#5B5CE6]"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Use Excel/CSV instead
                </Link>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConnectOpen(false)}
                    className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={connectMutation.isPending}
                    className="rounded-xl bg-[#5B5CE6] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#4B4CD6] disabled:opacity-50"
                  >
                    {connectMutation.isPending ? "Connecting..." : "Save & Connect"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
