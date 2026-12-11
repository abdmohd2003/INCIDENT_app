import { apiClient } from "@/lib/api/client";
import type { AuthRole, AuthWorkspace } from "@/lib/auth/session";

export type Workspace = AuthWorkspace & { role: AuthRole; createdAt: string };
export type Invitation = { id: string; email: string; role: AuthRole; expiresAt: string };
export const getWorkspaces = () => apiClient<{ workspaces: Workspace[] }>("/workspaces");
export const createWorkspace = (name: string) => apiClient<AuthWorkspace>("/workspaces", { method: "POST", body: JSON.stringify({ name }) });
export const getInvitations = () => apiClient<{ invitations: Invitation[] }>("/workspaces/invitations");
export const inviteMember = (email: string, role: AuthRole) => apiClient<Invitation & { joinPath: string }>("/workspaces/invitations", { method: "POST", body: JSON.stringify({ email, role }) });
export const revokeInvitation = (id: string) => apiClient(`/workspaces/invitations/${id}`, { method: "DELETE" });
export const changeMemberRole = (id: string, role: AuthRole) => apiClient(`/workspaces/members/${id}`, { method: "PATCH", body: JSON.stringify({ role }) });
export const removeMember = (id: string) => apiClient(`/workspaces/members/${id}`, { method: "DELETE" });
