"use client";
import Link from "next/link";
import { getExplanation } from "@/api/incidents/explanations";
import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bell, CheckCheck, Paperclip, Trash2 } from "lucide-react";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";
import {
  useUsers,
  useIncidents,
  incidentKeys,
} from "@/hooks/incidents/use-incidents";
import type { Incident } from "@/api/incidents/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Work = {
  tasks: {
    id: string;
    title: string;
    assignedToId: string | null;
    done: boolean;
    dueAt: string | null;
  }[];
  attachments: { id: string; name: string; size: number }[];
  links: {
    id: string;
    kind: string;
    issue: { id: string; number: number | null; title: string };
  }[];
  watching: boolean;
  watcherCount: number;
};
const selectClass =
  "min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const dateValue = (date?: string | null) => (date ? date.slice(0, 10) : "");
const field = (form: FormData, key: string) =>
  String(form.get(key) ?? "").trim();
export function IssueWorkPanel({
  issue,
  canWrite,
}: {
  issue: Incident;
  canWrite: boolean;
}) {
  const { isDemo } = useAuth();
  const qc = useQueryClient();
  const users = useUsers();
  const [reportDraft, setReportDraft] = useState<Incident["resolution"]>(null);
  const explanation = useQuery({
    queryKey: [...incidentKeys.detail(issue.id), "explanation"],
    queryFn: () => getExplanation(issue.id),
    retry: false,
  });
  const [relatedSearch, setRelatedSearch] = useState("");
  const [relatedOpen, setRelatedOpen] = useState(false);
  const related = useIncidents(
    {
      search: relatedSearch || undefined,
      limit: 20,
    },
    relatedOpen && !isDemo,
  );
  const base = `/incidents/${issue.id}/work`;
  const work = useQuery({
    queryKey: [...incidentKeys.detail(issue.id), "work"],
    queryFn: () => apiClient<Work>(base),
  });
  const mutate = useMutation({
    mutationFn: ({
      path,
      method,
      data,
    }: {
      path: string;
      method: string;
      data?: unknown;
    }) =>
      apiClient(`${base}${path}`, {
        method,
        ...(data ? { body: JSON.stringify(data) } : {}),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: incidentKeys.all });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Issue work saved.");
    },
    onError: (e) => {
      void qc.invalidateQueries({ queryKey: incidentKeys.all });
      toast.error(e.message);
    },
  });
  const save = (path: string, method: string, data?: unknown) =>
    mutate.mutate({ path, method, data });
  const people = users.data?.users.filter((p) => p.role !== "VIEWER") ?? [];
  const planning = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const date = field(f, "dueAt");
    save("/details", "PATCH", {
      dueAt: date ? new Date(`${date}T23:59:00`).toISOString() : null,
      blockedReason: field(f, "blockedReason") || null,
      labels: field(f, "labels")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      service: field(f, "service") || null,
    });
  };
  const task = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const date = field(f, "taskDue");
    mutate.mutate(
      {
        path: "/tasks",
        method: "POST",
        data: {
          title: field(f, "taskTitle"),
          assignedToId: field(f, "taskOwner") || null,
          dueAt: date ? new Date(`${date}T23:59:00`).toISOString() : null,
        },
      },
      { onSuccess: () => form.reset() },
    );
  };
  const report = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    mutate.mutate(
      {
        path: "/details",
        method: "PATCH",
        data: {
          resolution: Object.fromEntries(
            ["summary", "cause", "fix", "verification", "followUp"].map(
              (key) => [key, field(f, key)],
            ),
          ),
        },
      },
      { onSuccess: () => setReportDraft(null) },
    );
  };
  const draftReport = () => {
    const value = explanation.data;
    if (value?.status !== "ready" || value.stale || !value.record?.result) {
      toast.error(
        "Generate a current explanation first, then review its evidence.",
      );
      return;
    }
    const result = value.record.result.explanation;
    setReportDraft({
      summary: result.summary.text,
      cause: "Not recorded. Confirm the cause from the source evidence.",
      fix: "Not recorded. Describe the corrective action actually taken.",
      verification: "Not recorded. Add the checks actually performed.",
      followUp: result.unknowns.join("\n"),
    });
    toast.success("Report draft prepared. Review and edit before saving.");
  };
  const copyHandover = async () => {
    const value = explanation.data;
    if (value?.status !== "ready" || value.stale || !value.record?.result) {
      toast.error("Generate a current explanation first.");
      return;
    }
    const result = value.record.result;
    const text = [
      `${issue.number ? `TRC-${issue.number}` : issue.id}: ${issue.title}`,
      `Status: ${issue.status}. Owner: ${issue.assignedTo?.name ?? "Unassigned"}.`,
      result.explanation.summary.text,
      `Evidence: ${result.explanation.summary.evidenceIds.join(", ")}`,
      `Blocked: ${issue.blockedReason ?? "No blocker recorded"}`,
      "Pending tasks:",
      ...(work.data?.tasks
        .filter((t) => !t.done)
        .map(
          (t) =>
            `${t.title} — ${people.find((p) => p.id === t.assignedToId)?.name ?? "Unassigned"}${t.dueAt ? `, due ${dateValue(t.dueAt)}` : ""}`,
        ) ?? []),
      "Unknowns:",
      ...result.explanation.unknowns,
      "Review this AI-assisted handover against the issue record.",
    ].join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Handover copied for review.");
    } catch {
      toast.error("Clipboard access is unavailable in this browser.");
    }
  };
  const download = async (id: string) => {
    try {
      const f = await apiClient<{ name: string; base64: string }>(
        `${base}/attachments/${id}`,
      );
      const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/octet-stream" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Download failed.");
    }
  };
  return (
    <section
      className="scroll-mt-24 rounded-lg border border-border bg-card p-5"
      id="issue-work"
      aria-label="Issue work"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <CheckCheck className="size-4 text-primary" />
          Plan and track
        </h2>
        <Button
          variant="outline"
          size="sm"
          disabled={isDemo || mutate.isPending || !work.data}
          onClick={() =>
            save("/watch", "PUT", { watching: !work.data?.watching })
          }
        >
          <Bell className="size-4" />
          {work.data?.watching ? "Stop watching" : "Watch issue"} (
          {work.data?.watcherCount ?? 0})
        </Button>
      </div>
      {work.isError && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {work.error.message}
        </p>
      )}
      {issue.blockedReason && (
        <p className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
          <strong>Blocked:</strong> {issue.blockedReason}
        </p>
      )}
      <form
        key={`planning-${issue.updatedAt}`}
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={planning}
      >
        <label className="space-y-2 text-sm">
          Due date
          <Input
            name="dueAt"
            type="date"
            defaultValue={dateValue(issue.dueAt)}
            disabled={!canWrite || mutate.isPending}
          />
        </label>
        <label className="space-y-2 text-sm">
          Affected service
          <Input
            name="service"
            maxLength={80}
            placeholder="For example, Payments"
            defaultValue={issue.service ?? ""}
            disabled={!canWrite || mutate.isPending}
          />
        </label>
        <label className="space-y-2 text-sm">
          Labels, separated by commas
          <Input
            name="labels"
            placeholder="billing, customer-facing"
            defaultValue={issue.labels?.join(", ") ?? ""}
            disabled={!canWrite || mutate.isPending}
          />
        </label>
        <label className="space-y-2 text-sm">
          What is blocking progress?
          <Input
            name="blockedReason"
            maxLength={1000}
            placeholder="Leave blank when work can continue"
            defaultValue={issue.blockedReason ?? ""}
            disabled={!canWrite || mutate.isPending}
          />
        </label>
        {canWrite && (
          <div className="sm:col-span-2">
            <Button type="submit" variant="outline" disabled={mutate.isPending}>
              Save plan
            </Button>
          </div>
        )}
      </form>
      <div className="mt-6 border-t border-border pt-5">
        <h3 className="text-sm font-semibold">
          Tasks{" "}
          <span className="font-normal text-muted-foreground">
            {work.data?.tasks.filter((t) => t.done).length ?? 0}/
            {work.data?.tasks.length ?? 0}
          </span>
        </h3>
        <ul className="mt-3 divide-y divide-border">
          {work.data?.tasks.map((t) => (
            <li className="flex flex-wrap items-center gap-3 py-3" key={t.id}>
              <label className="flex min-w-0 flex-1 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={t.done}
                  disabled={!canWrite || mutate.isPending}
                  onChange={(e) => {
                    const done = e.target.checked;
                    qc.setQueryData<Work>(
                      [...incidentKeys.detail(issue.id), "work"],
                      (current) =>
                        current
                          ? {
                              ...current,
                              tasks: current.tasks.map((item) =>
                                item.id === t.id ? { ...item, done } : item,
                              ),
                            }
                          : current,
                    );
                    save(`/tasks/${t.id}`, "PATCH", { done });
                  }}
                />
                <span
                  className={`break-words ${t.done ? "text-muted-foreground line-through" : ""}`}
                >
                  {t.title}
                </span>
              </label>
              <select
                className={`${selectClass} max-w-40`}
                aria-label={`Owner for ${t.title}`}
                value={t.assignedToId ?? ""}
                disabled={!canWrite || mutate.isPending}
                onChange={(e) =>
                  save(`/tasks/${t.id}`, "PATCH", {
                    assignedToId: e.target.value || null,
                  })
                }
              >
                <option value="">Unassigned</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {t.dueAt && (
                <span className="text-xs text-muted-foreground">
                  Due {dateValue(t.dueAt)}
                </span>
              )}
              {canWrite && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete task ${t.title}`}
                  disabled={mutate.isPending}
                  onClick={() => save(`/tasks/${t.id}`, "DELETE")}
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
        {canWrite && (
          <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={task}>
            <Input
              name="taskTitle"
              aria-label="New task"
              placeholder="Add a concrete next step"
              maxLength={200}
              required
              className="sm:col-span-2"
            />
            <select
              name="taskOwner"
              aria-label="New task owner"
              className={selectClass}
            >
              <option value="">Unassigned</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <Input name="taskDue" type="date" aria-label="New task due date" />
            <div>
              <Button
                type="submit"
                variant="outline"
                disabled={mutate.isPending}
              >
                Add task
              </Button>
            </div>
          </form>
        )}
      </div>
      <details className="mt-6 border-t border-border pt-4">
        <summary className="cursor-pointer py-2 text-sm font-semibold">
          Resolution report {issue.resolution ? "· Saved" : ""}
        </summary>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          Record the fix and how it was checked. Keep unconfirmed causes
          explicit.
        </p>
        {canWrite && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={draftReport}>
              Draft report from explanation
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => void copyHandover()}
            >
              Copy handover summary
            </Button>
          </div>
        )}
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          AI drafts reuse the current saved explanation. They do not establish a
          confirmed cause or verified fix.
        </p>
        <form
          key={`report-${issue.updatedAt}-${reportDraft ? "draft" : "saved"}`}
          className="mt-4 space-y-4"
          onSubmit={report}
        >
          {(
            [
              { key: "summary", label: "What happened?", required: true },
              {
                key: "cause",
                label: "Confirmed cause or remaining uncertainty",
                required: false,
              },
              { key: "fix", label: "What fixed it?", required: true },
              {
                key: "verification",
                label: "How was the fix verified?",
                required: true,
              },
              { key: "followUp", label: "Follow-up work", required: false },
            ] as const
          ).map((f) => (
            <label className="block space-y-2 text-sm" key={f.key}>
              {f.label}
              <Textarea
                name={f.key}
                rows={2}
                maxLength={3000}
                defaultValue={(reportDraft ?? issue.resolution)?.[f.key] ?? ""}
                required={f.required}
                disabled={!canWrite || mutate.isPending}
              />
            </label>
          ))}
          {canWrite && (
            <Button type="submit" disabled={mutate.isPending}>
              Save resolution report
            </Button>
          )}
        </form>
      </details>
      <details
        className="mt-4 border-t border-border pt-4"
        onToggle={(event) => setRelatedOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer py-2 text-sm font-semibold">
          Related issues ({work.data?.links.length ?? 0})
        </summary>
        <ul className="space-y-2 py-3">
          {work.data?.links.map((l) => (
            <li
              className="flex items-center justify-between gap-3 text-sm"
              key={l.id}
            >
              <Link
                className="min-w-0 break-words text-primary hover:underline"
                href={`/incidents/${l.issue.id}`}
              >
                {l.kind}: {l.issue.number ? `TRC-${l.issue.number} ` : ""}
                {l.issue.title}
              </Link>
              {canWrite && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={mutate.isPending}
                  onClick={() => save(`/links/${l.id}`, "DELETE")}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
        {canWrite && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              save("/links", "POST", {
                targetId: field(f, "targetId"),
                kind: field(f, "kind"),
              });
            }}
          >
            <Input
              aria-label="Find related issue"
              placeholder="Search issues in this workspace"
              value={relatedSearch}
              onChange={(e) => setRelatedSearch(e.target.value)}
            />
            <select
              name="targetId"
              aria-label="Related issue"
              className={selectClass}
              required
              defaultValue=""
            >
              <option value="" disabled>
                Choose an issue
              </option>
              {related.data?.data
                .filter((i) => i.id !== issue.id)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.number ? `TRC-${i.number} ` : ""}
                    {i.title}
                  </option>
                ))}
            </select>
            <select
              name="kind"
              aria-label="Relationship type"
              className={selectClass}
            >
              <option value="related">Related to</option>
              <option value="blocks">Blocks</option>
              <option value="duplicate">Duplicate of</option>
            </select>
            <Button type="submit" variant="outline" disabled={mutate.isPending}>
              Link issue
            </Button>
          </form>
        )}
      </details>
      <details className="mt-4 border-t border-border pt-4">
        <summary className="cursor-pointer py-2 text-sm font-semibold">
          Attachments ({work.data?.attachments.length ?? 0})
        </summary>
        <p className="my-3 text-xs leading-5 text-muted-foreground">
          PNG, JPG, PDF, or text. Up to 256 KB each, 10 files per issue, and 20
          MB per workspace. Files download for review.
        </p>
        <ul>
          {work.data?.attachments.map((f) => (
            <li
              key={f.id}
              className="flex items-center justify-between gap-2 py-2"
            >
              <Button
                type="button"
                variant="link"
                className="min-w-0 whitespace-normal break-all text-left"
                onClick={() => void download(f.id)}
              >
                <Paperclip className="size-4 shrink-0" />
                {f.name} ({Math.ceil(f.size / 1024)} KB)
              </Button>
              {canWrite && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={mutate.isPending}
                  onClick={() => save(`/attachments/${f.id}`, "DELETE")}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
        {canWrite && (
          <Input
            aria-label="Upload attachment"
            type="file"
            accept="image/png,image/jpeg,text/plain,application/pdf"
            disabled={mutate.isPending}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 256 * 1024) {
                toast.error("Choose a file up to 256 KB.");
                return;
              }
              const reader = new FileReader();
              reader.onload = () =>
                save("/attachments", "POST", {
                  name: file.name,
                  contentType: file.type,
                  base64: String(reader.result).split(",")[1],
                });
              reader.onerror = () => toast.error("Could not read this file.");
              reader.readAsDataURL(file);
              e.target.value = "";
            }}
          />
        )}
      </details>
    </section>
  );
}
