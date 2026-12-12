"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { useUsers } from "@/hooks/incidents/use-incidents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
const selectClass =
  "min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
type Rule = {
  id: string;
  name: string;
  severity: string | null;
  service: string | null;
  label: string | null;
  assigneeId: string | null;
};
type Connection = { id: string; name: string };
export function TeamTools({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const users = useUsers();
  const [connection, setConnection] = useState<{
    secret: string;
    webhookPath: string;
  } | null>(null);
  const [importText, setImportText] = useState("");
  const [importResult, setImportResult] = useState("");
  const rules = useQuery({
    queryKey: ["automation-rules"],
    queryFn: () => apiClient<{ rules: Rule[] }>("/productivity/rules"),
  });
  const integrations = useQuery({
    queryKey: ["integrations"],
    queryFn: () =>
      apiClient<{ integrations: Connection[] }>("/productivity/integrations"),
    enabled: admin,
  });
  const change = useMutation({
    mutationFn: ({
      path,
      method,
      data,
    }: {
      path: string;
      method: string;
      data?: unknown;
    }) =>
      apiClient<unknown>(`/productivity${path}`, {
        method,
        ...(data ? { body: JSON.stringify(data) } : {}),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["automation-rules"] });
      void qc.invalidateQueries({ queryKey: ["integrations"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const exportData = async () => {
    try {
      const data = await apiClient("/productivity/export");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "tracelorn-issues.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed.");
    }
  };
  return (
    <>
      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Assignment rules</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Rules run when an issue is created. Matching labels are combined; the
          first valid assignee wins. Reminders for overdue issues are sent once
          to their owner and creator.
        </p>
        {rules.isError && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {rules.error.message}
          </p>
        )}
        <ul className="my-4 divide-y divide-border">
          {rules.data?.rules.map((r) => (
            <li
              key={r.id}
              className="flex items-center justify-between gap-3 py-3"
            >
              <div>
                <p className="text-sm font-medium">{r.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {r.severity ?? "Any severity"} · {r.service ?? "Any service"}
                  {r.label ? ` · Add ${r.label}` : ""}
                  {r.assigneeId
                    ? ` · Assign ${users.data?.users.find((u) => u.id === r.assigneeId)?.name ?? "team member"}`
                    : ""}
                </p>
              </div>
              {admin && (
                <Button
                  variant="ghost"
                  disabled={change.isPending}
                  onClick={() =>
                    change.mutate({ path: `/rules/${r.id}`, method: "DELETE" })
                  }
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
        {admin && (
          <form
            className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const f = new FormData(form);
              change.mutate(
                {
                  path: "/rules",
                  method: "POST",
                  data: {
                    name: f.get("name"),
                    severity: f.get("severity") || null,
                    service: f.get("service") || null,
                    assigneeId: f.get("assigneeId") || null,
                    label: f.get("label") || null,
                  },
                },
                {
                  onSuccess: () => {
                    form.reset();
                    toast.success("Rule created.");
                  },
                },
              );
            }}
          >
            <label className="space-y-2 text-sm">
              Rule name
              <Input name="name" required maxLength={80} />
            </label>
            <label className="space-y-2 text-sm">
              Match severity
              <select name="severity" className={selectClass}>
                <option value="">Any severity</option>
                {["SEV1", "SEV2", "SEV3", "SEV4"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="space-y-2 text-sm">
              Match service
              <Input name="service" placeholder="Any service" maxLength={80} />
            </label>
            <label className="space-y-2 text-sm">
              Assign to
              <select name="assigneeId" className={selectClass}>
                <option value="">Keep unassigned</option>
                {users.data?.users
                  .filter((u) => u.role !== "VIEWER")
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="space-y-2 text-sm">
              Add label
              <Input
                name="label"
                maxLength={40}
                placeholder="Optional if an assignee is chosen"
              />
            </label>
            <div className="self-end">
              <Button type="submit" disabled={change.isPending}>
                Create rule
              </Button>
            </div>
          </form>
        )}
      </section>
      {admin && (
        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="text-lg font-semibold">GitHub issue intake</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            New GitHub issues can become Tracelorn issues. Requests need a valid
            signature; delivery IDs prevent duplicate imports for 30 days.
            Configure GitHub only when a public HTTPS endpoint is available.
          </p>
          {integrations.isError && (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {integrations.error.message}
            </p>
          )}
          <ul className="my-4 divide-y divide-border">
            {integrations.data?.integrations.map((c) => (
              <li
                className="flex items-center justify-between gap-3 py-3"
                key={c.id}
              >
                <span className="text-sm">{c.name}</span>
                <Button
                  variant="ghost"
                  disabled={change.isPending}
                  onClick={() =>
                    change.mutate({
                      path: `/integrations/${c.id}`,
                      method: "DELETE",
                    })
                  }
                >
                  Disconnect
                </Button>
              </li>
            ))}
          </ul>
          <form
            className="flex flex-wrap gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              change.mutate(
                {
                  path: "/integrations",
                  method: "POST",
                  data: { name: f.get("name") },
                },
                {
                  onSuccess: (result) =>
                    setConnection(
                      result as { secret: string; webhookPath: string },
                    ),
                },
              );
            }}
          >
            <Input
              name="name"
              aria-label="GitHub connection name"
              placeholder="Repository or connection name"
              required
              maxLength={80}
              className="max-w-sm"
            />
            <Button type="submit" variant="outline" disabled={change.isPending}>
              Create connection
            </Button>
          </form>
          {connection && (
            <div className="mt-4 space-y-3 rounded-md border border-primary/30 p-4">
              <p className="text-sm">
                Copy this secret now. It is shown once. In GitHub, use
                application/json and subscribe to Issues events.
              </p>
              <label className="block space-y-2 text-sm">
                Webhook URL
                <Input
                  readOnly
                  value={
                    typeof window === "undefined"
                      ? connection.webhookPath
                      : `${window.location.origin}${connection.webhookPath}`
                  }
                />
              </label>
              <label className="block space-y-2 text-sm">
                Webhook secret
                <Input
                  readOnly
                  type="password"
                  value={connection.secret}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </label>
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(connection.secret)
                    .then(() => toast.success("Secret copied."))
                    .catch(() =>
                      toast.error("Select and copy the secret manually."),
                    );
                }}
              >
                Copy secret
              </Button>
              <Button variant="ghost" onClick={() => setConnection(null)}>
                Dismiss secret
              </Button>
            </div>
          )}
        </section>
      )}
      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Import and export</h2>
        <p className="my-3 text-sm leading-6 text-muted-foreground">
          Export the latest 1,000 issues, including tasks and resolution
          reports. Attachment files are excluded. Import creates new issues, up
          to 50 at a time, from a JSON array with title, description, severity,
          labels, service, and dueAt fields.
        </p>
        <Button variant="outline" onClick={() => void exportData()}>
          Download issues as JSON
        </Button>
        {admin && (
          <form
            className="mt-5 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                const parsed = JSON.parse(importText);
                const issues = Array.isArray(parsed) ? parsed : parsed.issues;
                change.mutate(
                  { path: "/import", method: "POST", data: { issues } },
                  {
                    onSuccess: (result) => {
                      const value = result as {
                        imported: string[];
                        message?: string;
                      };
                      setImportResult(
                        value.message ??
                          `${value.imported.length} issues imported.`,
                      );
                      setImportText("");
                      void qc.invalidateQueries({ queryKey: ["incidents"] });
                    },
                  },
                );
              } catch {
                toast.error(
                  "Paste a valid JSON array or an export with an issues array.",
                );
              }
            }}
          >
            <label className="block space-y-2 text-sm">
              Issues to import
              <Textarea
                rows={5}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={'[{"title":"Example issue","severity":"SEV3"}]'}
                required
                maxLength={500_000}
              />
            </label>
            <Button type="submit" disabled={change.isPending}>
              Import issues
            </Button>
            {importResult && (
              <p role="status" className="text-sm">
                {importResult}
              </p>
            )}
          </form>
        )}
      </section>
    </>
  );
}
