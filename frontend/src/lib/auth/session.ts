export type AuthRole = "ADMIN" | "RESPONDER" | "VIEWER";
export type AuthUser = { id: string; name?: string; email: string; role: AuthRole };
export type AuthSession = { user: AuthUser; isDemo: boolean; expiresAt: string };

export function removeLegacySession() {
  try { window.localStorage.removeItem("incident-auth-session"); } catch { /* Storage may be unavailable. */ }
}
export function safeRedirect(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\r\n]/.test(value)) return "/dashboard";
  return value;
}
