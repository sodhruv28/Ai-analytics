import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { apiFetch, clearStoredTokens, getStoredTokens, setStoredTokens } from "../api/client";
import type { TokenResponse, User } from "../types/api";
import { applyBrandTheme, getCachedBranding } from "../utils/brandTheme";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    email: string;
    full_name: string;
    password: string;
    workspace_name: string;
  }) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    const cached = getCachedBranding();
    if (cached) {
      applyBrandTheme(cached, false);
    }

    const { accessToken } = getStoredTokens();
    if (!accessToken) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<User>("/api/v1/auth/me");
      setUser(me);
      applyBrandTheme(me.branding ?? null, true);
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  const login = useCallback(
    async (email: string, password: string) => {
      const tokens = await apiFetch<TokenResponse>(
        "/api/v1/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
        },
        false
      );
      setStoredTokens(tokens);
      await loadMe();
    },
    [loadMe]
  );

  const register = useCallback(
    async (payload: { email: string; full_name: string; password: string; workspace_name: string }) => {
      const tokens = await apiFetch<TokenResponse>(
        "/api/v1/auth/register",
        {
          method: "POST",
          body: JSON.stringify({ ...payload, workspace_type: "company" }),
        },
        false
      );
      setStoredTokens(tokens);
      await loadMe();
    },
    [loadMe]
  );

  const logout = useCallback(() => {
    clearStoredTokens();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, refreshUser: loadMe, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
