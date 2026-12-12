"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Bookmark, Trash2 } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";
import { apiClient } from "@/lib/api/client";
import { useIncidents } from "@/hooks/incidents/use-incidents";
import type { IncidentListParams } from "@/api/incidents/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SeverityBadge } from "@/components/incidents/severity-badge";
import { StatusBadge } from "@/components/incidents/status-badge";

type SavedView = {
  id: string;
  name: string;
  shared: boolean;
  userId: string;
  filters: IncidentListParams;
};
const queues = [
  { id: "mine", name: "Assigned to me" },
  { id: "unassigned", name: "Unassigned" },
  { id: "critical", name: "Critical" },
  { id: "active", name: "All active" },
] as const;
export default function WorkPage() {
  const { user, isDemo } = useAuth();
  const qc = useQueryClient();
  const [queue, setQueue] = useState<IncidentListParams["queue"]>("mine");
  const [selected, setSelected] = useState<SavedView | null>(null);
  const [search, setSearch] = useState("");
  const [due, setDue] = useState<IncidentListParams["due"]>();
  const [service, setService] = useState("");
  const [label, setLabel] = useState("");
  const [page, setPage] = useState(1);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const params = {
    ...(selected?.filters ?? { queue }),
    ...(search ? { search } : {}),
    ...(due ? { due } : {}),
    ...(service ? { service } : {}),
    ...(label ? { label } : {}),
    page,
    limit: 20,
  };
  const issues = useIncidents(params);
  const views = useQuery({
    queryKey: ["saved-views"],
    queryFn: () => apiClient<{ views: SavedView[] }>("/productivity/views"),
  });
  const save = useMutation({
    mutationFn: () =>
      apiClient("/productivity/views", {
        method: "POST",
        body: JSON.stringify({
          name,
          shared,
          filters: { ...params, page: undefined, limit: undefined },
        }),
      }),
    onSuccess: () => {
      setName("");
      void qc.invalidateQueries({ queryKey: ["saved-views"] });
      toast.success("View saved.");
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiClient(`/productivity/views/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setSelected(null);
      void qc.invalidateQueries({ queryKey: ["saved-views"] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="workspace-page space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">My Work</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Pick up your next issue, or help clear the team’s queue.
          </p>
        </div>
        {!isDemo && user?.role !== "VIEWER" && (
          <Link
            href="/incidents?create=1"
            className="inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            <Plus className="size-4" />
            Create issue
          </Link>
        )}
      </header>
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Work queues"
      >
        {queues.map((item) => (
          <Button
            key={item.id}
            variant={!selected && queue === item.id ? "default" : "outline"}
            onClick={() => {
              setQueue(item.id);
              setSelected(null);
              setSearch("");
              setDue(undefined);
              setService("");
              setLabel("");
              setPage(1);
            }}
          >
            {item.name}
          </Button>
        ))}
      </div>
      {!!views.data?.views.length && (
        <div className="flex flex-wrap items-center gap-2">
          <Bookmark className="size-4 text-muted-foreground" />
          {views.data.views.map((view) => (
            <div className="inline-flex items-center" key={view.id}>
              <Button
                variant={selected?.id === view.id ? "secondary" : "ghost"}
                onClick={() => {
                  setSelected(view);
                  setSearch("");
                  setDue(undefined);
                  setService("");
                  setLabel("");
                  setPage(1);
                }}
              >
                {view.name}
                {view.shared ? " (team)" : ""}
              </Button>
              {!isDemo &&
                (view.userId === user?.id || user?.role === "ADMIN") && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${view.name} view`}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(view.id)}
                  >
                    <Trash2 className="size-3" />
                  </Button>
                )}
            </div>
          ))}
        </div>
      )}
      {views.isError && (
        <p role="alert" className="text-sm text-destructive">
          {views.error.message}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Input
          aria-label="Search work queue"
          placeholder="Search title, description, or TRC reference"
          className="max-w-md"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-2 text-sm">
          Deadline
          <select
            aria-label="Deadline filter"
            className="min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={due ?? ""}
            onChange={(e) => {
              setDue(
                (e.target.value || undefined) as IncidentListParams["due"],
              );
              setPage(1);
            }}
          >
            <option value="">Any deadline</option>
            <option value="overdue">Overdue</option>
            <option value="soon">Due in three days</option>
          </select>
        </label>
        <label className="space-y-2 text-sm">
          Service
          <Input
            value={service}
            onChange={(e) => {
              setService(e.target.value);
              setPage(1);
            }}
            placeholder="Exact service name"
            maxLength={80}
          />
        </label>
        <label className="space-y-2 text-sm">
          Label
          <Input
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              setPage(1);
            }}
            placeholder="Exact label"
            maxLength={40}
          />
        </label>
      </div>
      <section
        className="overflow-hidden rounded-lg border border-border bg-card"
        aria-label="Work queue issues"
      >
        {issues.isLoading ? (
          <p className="p-6 text-sm" role="status">
            Loading your queue…
          </p>
        ) : issues.isError ? (
          <p className="p-6 text-destructive" role="alert">
            {issues.error.message}
          </p>
        ) : !issues.data?.data.length ? (
          <div className="p-8">
            <h2 className="font-medium">Nothing in this queue</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Choose another queue or create an issue to get started.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {issues.data.data.map((issue) => (
              <li key={issue.id}>
                <Link
                  href={`/incidents/${issue.id}`}
                  className="block px-5 py-4 transition-colors hover:bg-muted/50"
                >
                  <div className="flex items-baseline gap-3">
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {issue.number
                        ? `TRC-${issue.number}`
                        : issue.id.slice(-6)}
                    </span>
                    <span className="min-w-0 flex-1 break-words text-sm font-medium">
                      {issue.title}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <SeverityBadge severity={issue.severity} />
                    <StatusBadge status={issue.status} />
                    {issue.dueAt && (
                      <span
                        className={`text-xs ${Date.parse(issue.dueAt) < issues.dataUpdatedAt ? "text-destructive" : "text-muted-foreground"}`}
                      >
                        Due {new Date(issue.dueAt).toLocaleDateString()}
                      </span>
                    )}
                    <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">
                      {issue.assignedTo?.name ?? "Unassigned"}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="flex items-center justify-between">
        <Button
          variant="outline"
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
        >
          Previous
        </Button>
        <span className="text-sm text-muted-foreground">
          Page {page} of {Math.max(1, issues.data?.pagination.totalPages ?? 1)}
        </span>
        <Button
          variant="outline"
          disabled={page >= (issues.data?.pagination.totalPages ?? 1)}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </Button>
      </div>
      {!isDemo && (
        <form
          className="flex flex-wrap items-center gap-3 border-t border-border pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Input
            aria-label="Saved view name"
            placeholder="Name this view"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            className="max-w-xs"
            required
          />
          {user?.role === "ADMIN" && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={shared}
                onChange={(e) => setShared(e.target.checked)}
              />
              Share with team
            </label>
          )}
          <Button
            type="submit"
            variant="outline"
            disabled={save.isPending || !name.trim()}
          >
            <Bookmark />
            Save this view
          </Button>
        </form>
      )}
    </div>
  );
}
