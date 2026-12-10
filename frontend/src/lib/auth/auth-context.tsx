"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { removeLegacySession, type AuthRole, type AuthSession, type AuthUser } from "./session";
import { disconnectSocket } from "@/lib/realtime/socket";

type AuthContextValue = {
  user: AuthUser | null; isDemo: boolean; isAuthenticated: boolean; isLoading: boolean; signedOut: boolean;
  rolePreview: AuthRole | null; roleForUi: AuthRole | null;
  login: (credentials: { email: string; password: string }) => Promise<void>;
  register: (details: { name: string; email: string; password: string }) => Promise<void>;
  enterDemo: () => Promise<void>; logout: () => Promise<void>;
  setRolePreview: (role: AuthRole | null) => void;
  hasRole: (roles: AuthRole | AuthRole[]) => boolean;
};
const AuthContext = createContext<AuthContextValue | undefined>(undefined);
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [rolePreview, setRolePreviewState] = useState<AuthRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const queryClient = useQueryClient();
  const clear = useCallback(() => {
    disconnectSocket(); queryClient.clear(); setSession(null); setRolePreviewState(null);
  }, [queryClient]);
  useEffect(() => {
    removeLegacySession();
    let active = true;
    apiClient<AuthSession>("/auth/session", { skipAuth: true })
      .then((value) => { if (active) setSession(value); })
      .catch(() => { if (active) setSession(null); })
      .finally(() => { if (active) setIsLoading(false); });
    window.addEventListener("incident:session-expired", clear);
    return () => { active = false; window.removeEventListener("incident:session-expired", clear); };
  }, [clear]);
  useEffect(() => {
    if (!session) return;
    const timeout = window.setTimeout(clear, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [session, clear]);
  const authenticate = useCallback(async (path: string, body?: unknown) => {
    const result = await apiClient<AuthSession>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined, skipAuth: true });
    disconnectSocket(); queryClient.clear(); setRolePreviewState(null); setSignedOut(false); setSession(result);
  }, [queryClient]);
  const login = useCallback((body: { email: string; password: string }) => authenticate("/auth/login", body), [authenticate]);
  const register = useCallback((body: { name: string; email: string; password: string }) => authenticate("/auth/register", body), [authenticate]);
  const enterDemo = useCallback(() => authenticate("/auth/demo"), [authenticate]);
  const logout = useCallback(async () => {
    await apiClient("/auth/logout", { method: "POST", skipAuth: true });
    clear();
    setSignedOut(true);
  }, [clear]);
  const setRolePreview = useCallback((role: AuthRole | null) => {
    if (process.env.NODE_ENV !== "production" && session && !session.isDemo) setRolePreviewState(role);
  }, [session]);
  const hasRole = useCallback((roles: AuthRole | AuthRole[]) => Boolean(session && (Array.isArray(roles) ? roles : [roles]).includes(session.user.role)), [session]);
  const value = useMemo(() => ({ user: session?.user ?? null, isDemo: session?.isDemo ?? false,
    isAuthenticated: Boolean(session), isLoading, signedOut, rolePreview,
    roleForUi: session ? rolePreview ?? session.user.role : null,
    login, register, enterDemo, logout, setRolePreview, hasRole }),
    [session, isLoading, signedOut, rolePreview, login, register, enterDemo, logout, setRolePreview, hasRole]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
