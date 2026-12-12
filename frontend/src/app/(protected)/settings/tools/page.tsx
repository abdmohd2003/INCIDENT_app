"use client";
import { TeamTools } from "@/components/team-tools";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Template = {
  id: string;
  name: string;
  title: string;
  description: string;
  severity: string;
};
export default function ToolsPage() {
  const { user, isDemo } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const templates = useQuery({
    queryKey: ["issue-templates"],
    queryFn: () =>
      apiClient<{ templates: Template[] }>("/productivity/templates"),
  });
  const create = useMutation({
    mutationFn: () =>
      apiClient("/productivity/templates", {
        method: "POST",
        body: JSON.stringify({ name, description }),
      }),
    onSuccess: () => {
      setName("");
      setDescription("");
      void qc.invalidateQueries({ queryKey: ["issue-templates"] });
      toast.success("Template created.");
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiClient(`/productivity/templates/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["issue-templates"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const admin = user?.role === "ADMIN" && !isDemo;
  return (
    <div className="workspace-page space-y-7">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">
          Workspace tools
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Give your team a consistent starting point.
        </p>
      </header>
      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Issue templates</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Available when creating an issue. Admins can add templates for this
          workspace.
        </p>
        {templates.isError && (
          <p role="alert" className="mt-3 text-destructive">
            {templates.error.message}
          </p>
        )}
        <ul className="mt-4 divide-y divide-border">
          {templates.data?.templates.map((t) => (
            <li
              className="flex items-start justify-between gap-4 py-4"
              key={t.id}
            >
              <div>
                <h3 className="text-sm font-medium">{t.name}</h3>
                <p className="mt-1 whitespace-pre-line text-xs leading-5 text-muted-foreground">
                  {t.description}
                </p>
              </div>
              {admin && t.id.startsWith("c") && (
                <Button
                  variant="ghost"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(t.id)}
                >
                  Delete
                </Button>
              )}
            </li>
          ))}
        </ul>
        {admin && (
          <form
            className="mt-5 space-y-3 border-t border-border pt-5"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <label className="block space-y-2 text-sm">
              Template name
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                required
              />
            </label>
            <label className="block space-y-2 text-sm">
              Questions to ask
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={5}
                maxLength={10_000}
                required
              />
            </label>
            <Button type="submit" disabled={create.isPending}>
              Create template
            </Button>
          </form>
        )}
      </section>
      {!isDemo && <TeamTools admin={admin} />}
    </div>
  );
}
