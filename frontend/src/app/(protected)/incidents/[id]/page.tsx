"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth/auth-context";
import { DEMO_SCENARIO_PATH } from "@/lib/project";
import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Activity,
  ArrowLeft,
  Loader2,
  MessageSquare,
  Pencil,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import dynamic from "next/dynamic";
const IncidentFormDialog = dynamic(
  () =>
    import("@/components/incidents/incident-form-dialog").then(
      (m) => m.IncidentFormDialog,
    ),
  {
    loading: () => (
      <p
        role="status"
        className="fixed bottom-4 right-4 z-50 rounded bg-card p-3 shadow"
      >
        Opening issue form…
      </p>
    ),
  },
);
import { IssueWorkPanel } from "@/components/incidents/issue-work-panel";
import { IncidentExplanation } from "@/components/incidents/incident-explanation";
import { SeverityBadge } from "@/components/incidents/severity-badge";
import { StatusBadge } from "@/components/incidents/status-badge";
import { StatusStepper } from "@/components/incidents/status-stepper";
import { useCan } from "@/lib/auth/use-can";
import {
  useAddIncidentComment,
  useAssignIncident,
  useIncident,
  useIncidentComments,
  useIncidentTimeline,
  useReopenIncident,
  useUpdateIncidentStatus,
  useUsers,
} from "@/hooks/incidents/use-incidents";
import type { IncidentStatus } from "@/api/incidents/types";

const NEXT_STATUS: Record<IncidentStatus, IncidentStatus | null> = {
  OPEN: "INVESTIGATING",
  INVESTIGATING: "MITIGATING",
  MITIGATING: "RESOLVING",
  RESOLVING: "RESOLVED",
  RESOLVED: null,
};

const STATUS_LABELS: Record<IncidentStatus, string> = {
  OPEN: "Open",
  INVESTIGATING: "Investigating",
  MITIGATING: "Mitigating",
  RESOLVING: "Resolving",
  RESOLVED: "Resolved",
};

export default function IncidentDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useCan();
  const { isDemo } = useAuth();
  const canMutate = can(["ADMIN", "RESPONDER"]);
  const { data: incident, isLoading, isError, error } = useIncident(id);
  const {
    data: commentsData,
    isLoading: commentsLoading,
    isError: commentsError,
    error: commentsQueryError,
  } = useIncidentComments(id);
  const {
    data: timelineData,
    isLoading: timelineLoading,
    isError: timelineError,
    error: timelineQueryError,
  } = useIncidentTimeline(id);
  const {
    data: usersData,
    isLoading: usersLoading,
    isError: usersError,
    error: usersQueryError,
  } = useUsers();
  const statusMutation = useUpdateIncidentStatus(id);
  const reopenMutation = useReopenIncident(id);
  const assignMutation = useAssignIncident(id);
  const [editOpen, setEditOpen] = useState(false);
  const [formLoaded, setFormLoaded] = useState(false);

  const [comment, setComment] = useState("");
  const commentMutation = useAddIncidentComment(id);

  if (isLoading) {
    return (
      <div className="workspace-page" role="status">
        <p className="text-sm text-muted-foreground">Loading issue...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="workspace-page">
        <Link href="/incidents" className="mb-5 inline-flex">
          <Button type="button" variant="ghost">
            <ArrowLeft />
            Back to issues
          </Button>
        </Link>
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-card p-6"
        >
          <p className="text-sm text-destructive">
            {error instanceof Error ? error.message : "Failed to load issue."}
          </p>
        </div>
      </div>
    );
  }

  if (!incident) {
    return (
      <div className="workspace-page">
        <Link href="/incidents" className="mb-5 inline-flex">
          <Button type="button" variant="ghost">
            <ArrowLeft />
            Back to issues
          </Button>
        </Link>
        <div className="rounded-lg border border-border bg-card p-6">
          <p className="text-sm font-medium">Issue not found.</p>
        </div>
      </div>
    );
  }

  const nextStatus = NEXT_STATUS[incident.status];
  const currentAssignee =
    usersData?.users.find((user) => user.id === incident.assignedToId) ??
    incident.assignedTo;
  const comments = commentsData?.comments ?? [];
  const timelineEvents = timelineData?.events ?? [];

  const changeStatus = async () => {
    if (!nextStatus) return;
    try {
      await statusMutation.mutateAsync({ status: nextStatus });
      toast.success(`Issue moved to ${STATUS_LABELS[nextStatus]}.`);
    } catch (mutationError) {
      toast.error(
        mutationError instanceof Error
          ? mutationError.message
          : "Failed to update issue status.",
      );
    }
  };

  const reopen = async () => {
    try {
      await reopenMutation.mutateAsync();
      toast.success("Issue reopened and moved to Open.");
    } catch (mutationError) {
      toast.error(
        mutationError instanceof Error
          ? mutationError.message
          : "Failed to reopen issue.",
      );
    }
  };

  const assign = async (userId: string) => {
    try {
      await assignMutation.mutateAsync(userId);
      toast.success("Issue assigned.");
    } catch (mutationError) {
      toast.error(
        mutationError instanceof Error
          ? mutationError.message
          : "Failed to assign issue.",
      );
    }
  };

  const submitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = comment.trim();
    if (!content) return;
    try {
      await commentMutation.mutateAsync(content);
      setComment("");
      toast.success("Comment added.");
    } catch (mutationError) {
      toast.error(
        mutationError instanceof Error
          ? mutationError.message
          : "Failed to add comment.",
      );
    }
  };

  return (
    <div className="workspace-page">
      <Link href="/incidents" className="mb-5 inline-flex">
        <Button type="button" variant="ghost">
          <ArrowLeft />
          Back to issues
        </Button>
      </Link>

      <header className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
          </div>
          <h1 className="wrap-break-word text-2xl font-semibold tracking-tight">
            {incident.title}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Created {new Date(incident.createdAt).toLocaleString()}
          </p>
        </div>

        {canMutate && (
          <div className="flex flex-wrap gap-2">
            {nextStatus && (
              <Button
                type="button"
                onClick={changeStatus}
                disabled={statusMutation.isPending || reopenMutation.isPending}
              >
                {statusMutation.isPending && (
                  <Loader2 className="animate-spin" />
                )}
                {nextStatus === "RESOLVED"
                  ? "Resolve issue"
                  : `Move to ${STATUS_LABELS[nextStatus]}`}
              </Button>
            )}
            {incident.status === "RESOLVED" && (
              <Button
                type="button"
                onClick={reopen}
                disabled={reopenMutation.isPending || statusMutation.isPending}
              >
                {reopenMutation.isPending && (
                  <Loader2 className="animate-spin" />
                )}
                Reopen issue
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFormLoaded(true);
                setEditOpen(true);
              }}
            >
              Edit
            </Button>
          </div>
        )}
      </header>

      {isDemo && `/incidents/${id}` === DEMO_SCENARIO_PATH && (
        <section
          className="mb-6 rounded-lg border border-primary/25 bg-primary/5 p-4"
          aria-label="Sample issue guide"
        >
          <h2 className="text-sm font-medium">Inside the sample response</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Start with the impact, read the responder notes, then follow the
            timeline. This fictional issue was resolved in 47 minutes.
          </p>
          <nav
            aria-label="Response sections"
            className="mt-3 flex flex-wrap gap-5 text-sm text-primary"
          >
            <a href="#incident-context" className="hover:underline">
              Impact and context
            </a>
            <a href="#response-comments" className="hover:underline">
              Responder notes
            </a>
            <a href="#response-timeline" className="hover:underline">
              Response timeline
            </a>
          </nav>
        </section>
      )}

      <div className="mb-6 overflow-x-auto">
        <StatusStepper currentStatus={incident.status} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-6">
          <IncidentExplanation incidentId={id} />
          <IssueWorkPanel issue={incident} canWrite={canMutate} />
          <section
            id="incident-context"
            className="scroll-mt-24 rounded-lg border border-border bg-card p-5"
          >
            <h2 className="mb-4 font-semibold">Impact and context</h2>
            <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
              {incident.description || "No description provided."}
            </p>
          </section>

          <section
            id="response-comments"
            className="rounded-lg border border-border bg-card p-5"
          >
            <h2 className="mb-4 font-semibold">Comments</h2>
            {commentsLoading ? (
              <p className="text-sm text-muted-foreground">
                Loading comments...
              </p>
            ) : commentsError ? (
              <p role="alert" className="text-sm text-destructive">
                {commentsQueryError instanceof Error
                  ? commentsQueryError.message
                  : "Failed to load comments."}
              </p>
            ) : comments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No comments yet.</p>
            ) : (
              <div className="space-y-4">
                {comments.map((item) => (
                  <article
                    key={item.id}
                    id={`comment-${item.id}`}
                    className="scroll-mt-24 border-b border-border pb-4 last:border-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="text-sm font-medium">{item.user.name}</p>
                      <time
                        dateTime={item.createdAt}
                        className="text-xs text-muted-foreground"
                      >
                        {new Date(item.createdAt).toLocaleString()}
                      </time>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                      {item.content}
                    </p>
                  </article>
                ))}
              </div>
            )}

            {canMutate && (
              <form
                onSubmit={submitComment}
                className="mt-5 border-t border-border pt-4"
              >
                <label htmlFor="incident-comment" className="sr-only">
                  Add a comment
                </label>
                {canMutate && (
                  <label className="mb-3 block space-y-2 text-sm">
                    Mention a teammate
                    <select
                      aria-label="Mention a teammate"
                      className="min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value=""
                      onChange={(e) => {
                        if (e.target.value)
                          setComment(
                            (text) =>
                              `${text}${text && !text.endsWith(" ") ? " " : ""}@${e.target.value} `,
                          );
                      }}
                    >
                      <option value="">Choose a teammate</option>
                      {usersData?.users.map((person) => (
                        <option key={person.id} value={person.email}>
                          {person.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <Textarea
                  id="incident-comment"
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder="Add a comment..."
                  rows={4}
                  disabled={commentMutation.isPending}
                />
                <div className="mt-2 flex justify-end">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={commentMutation.isPending || !comment.trim()}
                  >
                    {commentMutation.isPending && (
                      <Loader2 className="animate-spin" />
                    )}
                    Add comment
                  </Button>
                </div>
              </form>
            )}
          </section>

          <section
            id="response-timeline"
            className="rounded-lg border border-border bg-card p-5"
          >
            <h2 className="mb-4 flex items-center gap-2 font-semibold">
              <Activity className="size-4" />
              Timeline
            </h2>
            {timelineLoading ? (
              <p className="text-sm text-muted-foreground">
                Loading timeline...
              </p>
            ) : timelineError ? (
              <p role="alert" className="text-sm text-destructive">
                {timelineQueryError instanceof Error
                  ? timelineQueryError.message
                  : "Failed to load timeline."}
              </p>
            ) : timelineEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No events recorded.
              </p>
            ) : (
              <ol className="space-y-4">
                {timelineEvents.map((event) => {
                  const EventIcon =
                    event.type === "COMMENT_ADDED"
                      ? MessageSquare
                      : event.type === "ASSIGNED" || event.type === "UNASSIGNED"
                        ? UserRound
                        : event.type === "UPDATED"
                          ? Pencil
                          : Activity;

                  return (
                    <li
                      key={event.id}
                      id={`event-${event.id}`}
                      className="flex scroll-mt-24 gap-3"
                    >
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
                        <EventIcon className="size-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <p className="text-sm font-medium">
                            {event.type.charAt(0) +
                              event.type
                                .slice(1)
                                .toLowerCase()
                                .replaceAll("_", " ")}
                          </p>
                          <time
                            dateTime={event.createdAt}
                            className="text-xs text-muted-foreground"
                          >
                            {new Date(event.createdAt).toLocaleString()}
                          </time>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {event.message}
                        </p>
                        {event.user && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {event.user.name}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-lg border border-border bg-card p-5">
            <h2 className="mb-4 font-semibold">Assignment</h2>
            {currentAssignee && (
              <p className="mb-3 text-sm">
                <span className="font-medium">{currentAssignee.name}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {currentAssignee.email}
                </span>
              </p>
            )}
            {canMutate &&
              (usersLoading ? (
                <p className="text-sm text-muted-foreground">
                  Loading users...
                </p>
              ) : usersError ? (
                <p role="alert" className="text-sm text-destructive">
                  {usersQueryError instanceof Error
                    ? usersQueryError.message
                    : "Failed to load users."}
                </p>
              ) : (
                <label className="block space-y-2">
                  <span className="text-xs text-muted-foreground">
                    Assign to
                  </span>
                  <select
                    aria-label="Assign issue to a user"
                    value={incident.assignedToId ?? ""}
                    onChange={(event) => {
                      if (event.target.value) void assign(event.target.value);
                    }}
                    disabled={assignMutation.isPending}
                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm disabled:opacity-50"
                  >
                    {!incident.assignedToId && (
                      <option value="" disabled>
                        Select a user
                      </option>
                    )}
                    {usersData?.users
                      .filter((user) => user.role !== "VIEWER")
                      .map((user) => (
                        <option key={user.id} value={user.id}>
                          {user.name} ({user.email})
                        </option>
                      ))}
                  </select>
                  {assignMutation.isPending && (
                    <span className="block text-xs text-muted-foreground">
                      Assigning...
                    </span>
                  )}
                </label>
              ))}
            {!currentAssignee && !canMutate && (
              <p className="text-sm text-muted-foreground">Unassigned</p>
            )}
          </section>

          <section className="rounded-lg border border-border bg-card p-5">
            <h2 className="mb-4 font-semibold">Issue record</h2>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Issue ID</dt>
                <dd className="mt-1 break-all font-mono text-xs">
                  {incident.number ? `TRC-${incident.number}` : incident.id}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Created by</dt>
                <dd className="mt-1 break-all text-xs">
                  {incident.createdBy?.name ?? incident.createdById}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Created</dt>
                <dd className="mt-1">
                  {new Date(incident.createdAt).toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Updated</dt>
                <dd className="mt-1">
                  {new Date(incident.updatedAt).toLocaleString()}
                </dd>
              </div>
              {incident.resolvedAt && (
                <div>
                  <dt className="text-xs text-muted-foreground">Resolved</dt>
                  <dd className="mt-1">
                    {new Date(incident.resolvedAt).toLocaleString()}
                  </dd>
                </div>
              )}
            </dl>
          </section>
        </aside>
      </div>

      {(editOpen || formLoaded) && (
        <IncidentFormDialog
          mode="edit"
          open={editOpen}
          onOpenChange={setEditOpen}
          incident={incident}
        />
      )}
    </div>
  );
}
