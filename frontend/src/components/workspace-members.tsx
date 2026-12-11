"use client";

import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { changeMemberRole, getInvitations, inviteMember, removeMember, revokeInvitation } from "@/api/workspaces";
import type { AuthRole } from "@/lib/auth/session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const selectClass = "min-h-11 rounded-md border border-input bg-background px-3 text-sm";
export function RoleSelect({ value, onChange, label, disabled, id }: { value: AuthRole; onChange: (value: AuthRole) => void; label: string; disabled?: boolean; id?: string }) {
  return <select id={id} aria-label={label} className={selectClass} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as AuthRole)}>
    <option value="VIEWER">Viewer</option><option value="RESPONDER">Responder</option><option value="ADMIN">Admin</option>
  </select>;
}

export function MemberActions({ id, role, name }: { id: string; role: AuthRole; name: string }) {
  const [selected, setSelected] = useState(role);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const queryClient = useQueryClient();
  async function change(remove = false) {
    if (remove && !window.confirm(`Remove ${name} from this workspace? Their access will end immediately. Their issue history will remain.`)) return;
    setPending(true); setMessage("");
    try {
      if (remove) await removeMember(id); else await changeMemberRole(id, selected);
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      await queryClient.invalidateQueries({ queryKey: ["incidents"] });
      setMessage("Access updated. The member must sign in again.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update access."); }
    finally { setPending(false); }
  }
  return <div className="mt-3 space-y-2">
    <div className="flex flex-wrap items-center gap-2"><RoleSelect value={selected} onChange={setSelected} label={`Role for ${name}`} disabled={pending} />
      <Button variant="outline" disabled={pending || selected === role} onClick={() => void change()}>Save role</Button>
      <Button variant="ghost" disabled={pending} onClick={() => void change(true)}>Remove member</Button></div>
    {message && <p role="status" className="text-xs leading-5 text-muted-foreground">{message}</p>}
  </div>;
}

export function InvitationsPanel({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["workspace-invitations", workspaceId], queryFn: getInvitations });
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AuthRole>("VIEWER");
  const [link, setLink] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  async function invite(event: FormEvent) {
    event.preventDefault(); setPending(true); setMessage(""); setLink("");
    try { const result = await inviteMember(email, role); setLink(`${window.location.origin}${result.joinPath}`); setEmail(""); await query.refetch(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not create invitation."); }
    finally { setPending(false); }
  }
  async function revoke(id: string) {
    setPending(true); setMessage("");
    try { await revokeInvitation(id); setLink(""); await queryClient.invalidateQueries({ queryKey: ["workspace-invitations", workspaceId] }); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not revoke invitation."); }
    finally { setPending(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); setMessage("Invitation link copied. Share it privately with the person you invited."); }
    catch { setMessage("Select and copy the invitation link below."); }
  }
  return <section aria-labelledby="invite-heading" className="mt-10 border-t border-border pt-8">
    <h2 id="invite-heading" className="text-lg font-medium">Invite a teammate</h2>
    <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Create a private link for their email address. It expires in seven days and can be used once. You share the link; the app does not send an email.</p>
    <form onSubmit={(event) => void invite(event)} className="mt-5 flex flex-col items-start gap-3 sm:flex-row sm:items-end">
      <div className="w-full sm:max-w-sm"><label htmlFor="invite-email" className="mb-2 block text-sm font-medium">Teammate’s email</label><Input id="invite-email" type="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} disabled={pending} autoComplete="off" /></div>
      <div><label className="mb-2 block text-sm font-medium" htmlFor="invite-role">Access</label><RoleSelect id="invite-role" label="Invitation access" value={role} onChange={setRole} disabled={pending} /></div>
      <Button type="submit" disabled={pending}>Create invitation</Button>
    </form>
    {role === "ADMIN" && <p className="mt-3 text-sm text-muted-foreground">Admins can invite people and change their workspace access.</p>}
    {(message || query.error) && <p role="status" className="mt-4 text-sm text-muted-foreground">{message || query.error?.message}</p>}
    {link && <div className="mt-5 max-w-2xl space-y-3 rounded-lg border border-primary/30 bg-card p-4"><label htmlFor="invitation-link" className="block text-sm font-medium">Private invitation link — copy it now</label><Input id="invitation-link" readOnly value={link} onFocus={(event) => event.target.select()} /><Button variant="outline" onClick={() => void copy()}>Copy invitation link</Button><p className="text-xs leading-5 text-muted-foreground">The full link is shown only now. Create a replacement if you lose it.</p></div>}
    {Boolean(query.data?.invitations.length) && <div className="mt-7"><h3 className="text-sm font-medium">Pending invitations</h3><ul className="mt-3 divide-y divide-border">{query.data?.invitations.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="break-all text-sm">{item.email}</p><p className="mt-1 text-xs text-muted-foreground">{item.role} · Expires {new Date(item.expiresAt).toLocaleDateString()}</p></div><Button variant="ghost" disabled={pending} onClick={() => void revoke(item.id)}>Revoke invitation</Button></li>)}</ul></div>}
  </section>;
}
