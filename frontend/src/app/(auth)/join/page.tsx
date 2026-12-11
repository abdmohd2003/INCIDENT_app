"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth/auth-context";
import { useAuthConfig } from "@/lib/auth/use-auth-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Brand } from "@/components/brand";

const subscribe = (callback: () => void) => { window.addEventListener("hashchange", callback); return () => window.removeEventListener("hashchange", callback); };
export default function JoinWorkspacePage() {
  const token = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => "");
  const { isLoading, isAuthenticated, user, login, register, acceptInvitation } = useAuth();
  const config = useAuthConfig();
  const router = useRouter();
  const [create, setCreate] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault(); setPending(true); setError("");
    try {
      if (isAuthenticated) { await acceptInvitation(token); router.replace("/dashboard"); }
      else if (event) {
        const data = new FormData(event.currentTarget);
        const credentials = { email: String(data.get("email")), password: String(data.get("password")) };
        if (create) { await register({ ...credentials, name: String(data.get("name")), inviteToken: token }); router.replace("/dashboard"); }
        else await login(credentials);
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not join workspace."); }
    finally { setPending(false); }
  }
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  return <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
    <Link href="/" className="mb-10" aria-label="Tracelorn home"><Brand /></Link>
    <h1 className="text-2xl font-medium tracking-tight">Join a workspace</h1>
    {isLoading || config.isLoading ? <p role="status" className="mt-4 text-sm">Checking your account…</p>
      : config.data?.demoEnabled ? <p className="mt-4 text-sm text-muted-foreground">Invitations are available in the private product. This installation is a read-only demo.</p>
      : !valid ? <p role="alert" className="mt-4 text-sm">Open the complete invitation link shared by your workspace admin.</p>
      : <>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">Use the email address the invitation was sent to. Your workspace access is set by its admin.</p>
        {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
        {isAuthenticated ? <div className="mt-6 space-y-4"><p className="break-all text-sm">Signed in as {user?.email}</p><Button disabled={pending} onClick={() => void submit()}>Join workspace</Button><p className="text-xs leading-5 text-muted-foreground">Joining opens the invited workspace. Your other memberships stay available.</p></div>
          : <><form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
            {create && <div><label htmlFor="join-name" className="mb-2 block text-sm font-medium">Name</label><Input id="join-name" name="name" required maxLength={100} autoComplete="name" disabled={pending} /></div>}
            <div><label htmlFor="join-email" className="mb-2 block text-sm font-medium">Invited email address</label><Input id="join-email" type="email" name="email" autoComplete="email" required maxLength={254} disabled={pending} /></div>
            <div><label htmlFor="join-password" className="mb-2 block text-sm font-medium">Password</label><Input id="join-password" type="password" name="password" autoComplete={create ? "new-password" : "current-password"} required minLength={create ? 12 : 1} maxLength={72} disabled={pending} />{create && <p className="mt-2 text-xs text-muted-foreground">Use at least 12 characters.</p>}</div>
            <Button type="submit" disabled={pending} className="w-full">{pending ? "Please wait…" : create ? "Create account and join" : "Sign in to accept invitation"}</Button>
          </form><Button className="mt-4" variant="ghost" disabled={pending} onClick={() => { setCreate(!create); setError(""); }}>{create ? "Use an existing account" : "Create an account with this invitation"}</Button></>}
      </>}
  </main>;
}
