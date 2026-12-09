"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  clearStoredSession,
  getStoredSession,
  setStoredSession,
  type AuthRole,
  type AuthSession,
  type AuthUser,
} from "@/lib/auth/session";
import { apiClient } from "@/lib/api/client";

type LoginCredentials = {
  email: string;
  password: string;
};

type RegistrationDetails = LoginCredentials & {
  name: string;
};

type LoginResponse = {
  user: {
    id: string;
    name?: string;
    email: string;
    role?: AuthRole;
  };
  token: string;
};

type AuthContextValue = {
  user: AuthUser | null;
  token: string | null;
  rolePreview: AuthRole | null;
  roleForUi: AuthRole | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (credentials: LoginCredentials) => Promise<void>;
  register: (details: RegistrationDetails) => Promise<void>;
  logout: () => void;
  setRolePreview: (role: AuthRole | null) => void;
  hasRole: (roles: AuthRole | AuthRole[]) => boolean;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const ROLE_PREVIEW_ENABLED = process.env.NODE_ENV !== "production";

export function AuthProvider({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [rolePreview, setRolePreviewState] = useState<AuthRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const storedSession = getStoredSession();
    const isValidSession = storedSession && storedSession.token && storedSession.user
      && storedSession.user.id && storedSession.user.email
      && ["ADMIN", "RESPONDER", "VIEWER"].includes(storedSession.user.role);
    if (storedSession && !isValidSession) clearStoredSession();

    // Restore browser-only storage after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSession(isValidSession ? storedSession : null);
    setIsLoading(false);
  }, []);

  const saveAuthResponse = useCallback((result: LoginResponse) => {
    if (
      !result ||
      !result.user ||
      !result.user.id ||
      !result.user.email ||
      !result.user.role ||
      !["ADMIN", "RESPONDER", "VIEWER"].includes(result.user.role) ||
      !result.token
    ) {
      throw new Error("Invalid authentication response from server");
    }

    const user: AuthUser = {
      id: result.user.id,
      name: result.user.name,
      email: result.user.email,
      role: result.user.role,
    };

    const nextSession: AuthSession = { user, token: result.token };
    setRolePreviewState(null);
    setStoredSession(nextSession);
    setSession(nextSession);
  }, []);

  const login = useCallback(async (credentials: LoginCredentials) => {
    const result = await apiClient<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(credentials),
      skipAuth: true,
    });

    saveAuthResponse(result);
  }, [saveAuthResponse]);

  const register = useCallback(async (details: RegistrationDetails) => {
    const result = await apiClient<LoginResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(details),
      skipAuth: true,
    });

    saveAuthResponse(result);
  }, [saveAuthResponse]);

  const logout = useCallback(() => {
    setRolePreviewState(null);
    clearStoredSession();
    setSession(null);
  }, []);

  const setRolePreview = useCallback(
    (role: AuthRole | null) => {
      if (!ROLE_PREVIEW_ENABLED || !session) {
        return;
      }

      setRolePreviewState(role === session.user.role ? null : role);
    },
    [session],
  );

  const roleForUi = session
    ? ROLE_PREVIEW_ENABLED
      ? rolePreview ?? session.user.role
      : session.user.role
    : null;

  const hasRole = useCallback(
    (roles: AuthRole | AuthRole[]) => {
      if (!session) {
        return false;
      }

      const allowedRoles = Array.isArray(roles) ? roles : [roles];

      return allowedRoles.includes(session.user.role);
    },
    [session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      token: session?.token ?? null,
      rolePreview: ROLE_PREVIEW_ENABLED ? rolePreview : null,
      roleForUi,
      isAuthenticated: Boolean(session),
      isLoading,
      login,
      register,
      logout,
      setRolePreview,
      hasRole,
    }),
    [
      session,
      rolePreview,
      roleForUi,
      isLoading,
      login,
      register,
      logout,
      setRolePreview,
      hasRole,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
}