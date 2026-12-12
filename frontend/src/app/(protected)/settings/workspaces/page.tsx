"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Building2, Check, ArrowRight, Loader2 } from "lucide-react";
import { createWorkspace, getWorkspaces } from "@/api/workspaces";
import { useAuth } from "@/lib/auth/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function WorkspacesPage() {
  const { workspace, isDemo, switchWorkspace } = useAuth();
  const query = useQuery({ queryKey: ["workspaces"], queryFn: getWorkspaces, enabled: !isDemo });
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  async function open(id: string) {
    setPending(true); setMessage("");
    try { await switchWorkspace(id); router.replace("/dashboard"); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not open workspace."); setPending(false); }
  }
  async function create(event: FormEvent) {
    event.preventDefault(); setPending(true); setMessage("");
    try { const created = await createWorkspace(name.trim()); await open(created.id); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not create workspace."); setPending(false); }
  }
  if (isDemo) return <div className="workspace-page"><h1 className="text-2xl font-medium">Demo workspace</h1><p className="mt-3 text-muted-foreground">Workspace management is available in the private product.</p></div>;
  return <div className="workspace-page max-w-4xl">
    <h1 className="text-[28px] font-medium tracking-tight">Workspaces</h1>
    <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">Keep each team’s issues and members together. Other workspaces have their own records and permissions.</p>
    {(message || query.error) && <p role="alert" className="mt-5 text-sm text-destructive">{message || query.error?.message}</p>}
    {query.isPending && <p role="status" className="mt-6 text-sm">Loading workspaces…</p>}
    <ul className="mt-8 divide-y divide-border rounded-xl border border-border bg-card">
      {query.data?.workspaces.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex min-w-0 items-center gap-3"><Building2 aria-hidden="true" className="size-5 shrink-0 text-primary" /><div className="min-w-0"><p className="wrap-break-word font-medium">{item.name}</p><p className="mt-1 text-xs text-muted-foreground">{item.role[0] + item.role.slice(1).toLowerCase()}</p></div></div>
        {item.id === workspace?.id ? <span className="inline-flex items-center gap-2 text-sm text-primary"><Check className="size-4" />Current workspace</span>
          : <Button variant="outline" disabled={pending} onClick={() => void open(item.id)}>Open workspace<ArrowRight aria-hidden="true" /></Button>}
      </li>)}
    </ul>
    <section className="mt-10 max-w-xl border-t border-border pt-8" aria-labelledby="create-workspace-heading">
      <h2 id="create-workspace-heading" className="text-lg font-medium">Create a workspace</h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">Start with an empty issue list. You’ll be its first admin and can invite your team.</p>
      <form className="mt-5 space-y-3" onSubmit={(event) => void create(event)}>
        <label htmlFor="workspace-name" className="block text-sm font-medium">Workspace name</label>
        <Input id="workspace-name" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} disabled={pending} placeholder="Your team or organization" />
        <Button disabled={pending || !name.trim()} type="submit">{pending && <Loader2 className="animate-spin" aria-hidden="true" />}Create workspace</Button>
      </form>
    </section>
  </div>;
}
