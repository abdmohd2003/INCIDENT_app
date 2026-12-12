"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth/auth-context";
import { apiClient } from "@/lib/api/client";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  incidentFormSchema,
  type IncidentFormValues,
} from "@/api/incidents/incident-form-schema";
import type { Incident } from "@/api/incidents/types";
import {
  useCreateIncident,
  useUpdateIncident,
} from "@/hooks/incidents/use-incidents";

type IncidentFormDialogProps = {
  mode: "create" | "edit";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  incident?: Incident;
  onSuccess?: () => void;
};

export function IncidentFormDialog({
  mode,
  open,
  onOpenChange,
  incident,
  onSuccess,
}: IncidentFormDialogProps) {
  const { user, workspace } = useAuth();
  const [aiNotes, setAiNotes] = useState("");
  const [aiId, setAiId] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const ai = useQuery({
    queryKey: ["ai-issue-draft", aiId],
    queryFn: () =>
      apiClient<{
        status: string;
        errorMessage: string | null;
        result: {
          title: string;
          description: string;
          redacted: boolean;
          evidence: { id: string; text: string }[];
        } | null;
      }>(`/productivity/ai-drafts/${aiId}`),
    enabled: Boolean(aiId) && open,
    refetchInterval: (q) =>
      ["QUEUED", "PROCESSING"].includes(q.state.data?.status ?? "QUEUED")
        ? 2000
        : false,
    retry: false,
  });
  const queryClient = useQueryClient();
  const draftKey = `tracelorn:draft:${user?.id}:${workspace?.id}`;
  const templates = useQuery({
    queryKey: ["issue-templates"],
    queryFn: () =>
      apiClient<{
        templates: {
          id: string;
          name: string;
          title: string;
          description: string;
          severity: "SEV1" | "SEV2" | "SEV3" | "SEV4";
        }[];
      }>("/productivity/templates"),
    enabled: open && mode === "create",
  });
  const createMutation = useCreateIncident();
  const updateMutation = useUpdateIncident(incident?.id ?? "");
  const mutation = mode === "create" ? createMutation : updateMutation;
  const form = useForm<IncidentFormValues>({
    resolver: zodResolver(incidentFormSchema),
    defaultValues: {
      title: "",
      description: "",
      severity: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    let draft: Partial<IncidentFormValues> = {};
    try {
      if (mode === "create")
        draft = JSON.parse(sessionStorage.getItem(draftKey) ?? "{}");
    } catch {
      /* Storage may be unavailable. */
    }
    form.reset({
      title: mode === "edit" ? (incident?.title ?? "") : (draft.title ?? ""),
      description:
        mode === "edit"
          ? (incident?.description ?? "")
          : (draft.description ?? ""),
      severity:
        mode === "edit" ? (incident?.severity ?? "") : (draft.severity ?? ""),
    });
  }, [open, mode, incident, form, draftKey]);
  useEffect(() => {
    if (!open || mode !== "create") return;
    return form.subscribe({
      formState: { values: true },
      callback: ({ values }) => {
        try {
          sessionStorage.setItem(draftKey, JSON.stringify(values));
        } catch {
          /* Drafts are best effort. */
        }
      },
    });
  }, [open, mode, draftKey, form]);

  const submit = form.handleSubmit(async (values) => {
    const description = values.description.trim();
    const severity = values.severity || undefined;
    const input = {
      title: values.title,
      ...(description ? { description } : {}),
      ...(severity ? { severity } : {}),
    };

    try {
      if (mode === "create") {
        await createMutation.mutateAsync(input);
        toast.success("Issue created.");
      } else if (incident) {
        await updateMutation.mutateAsync(input);
        toast.success("Issue updated.");
      } else {
        return;
      }

      form.reset();
      try {
        sessionStorage.removeItem(draftKey);
      } catch {
        /* Storage may be unavailable. */
      }
      onOpenChange(false);
      onSuccess?.();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : `Failed to ${mode} issue.`,
      );
    }
  });

  const pending = mutation.isPending;
  const title = mode === "create" ? "Create issue" : "Edit issue";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(90vh,42rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {mode === "create"
              ? "Record an issue for the response team."
              : "Update the issue title, description, or severity."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} noValidate className="space-y-4">
          {mode === "create" && (
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="issue-template">
                Start from a template
              </label>
              <select
                id="issue-template"
                defaultValue=""
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                onChange={(e) => {
                  const template = templates.data?.templates.find(
                    (t) => t.id === e.target.value,
                  );
                  if (template)
                    form.reset({
                      title: template.title,
                      description: template.description,
                      severity: template.severity,
                    });
                }}
              >
                <option value="">Blank issue</option>
                {templates.data?.templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                Unfinished drafts are restored in this browser tab.
              </p>
              {templates.isError && (
                <p role="alert" className="text-xs text-destructive">
                  Templates could not load. You can still create a blank issue.
                </p>
              )}
            </div>
          )}
          {mode === "create" && (
            <details className="rounded-md border border-border p-3">
              <summary className="cursor-pointer py-1 text-sm font-medium">
                Draft from rough notes with AI
              </summary>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                Optional. Notes are sent to the configured AI provider. Review
                the draft before creating an issue.
              </p>
              <label className="mt-3 block space-y-2 text-sm">
                Rough notes
                <Textarea
                  value={aiNotes}
                  onChange={(e) => setAiNotes(e.target.value)}
                  maxLength={6000}
                  rows={3}
                />
              </label>
              <Button
                type="button"
                variant="outline"
                className="mt-3"
                disabled={
                  aiBusy ||
                  ["QUEUED", "PROCESSING"].includes(ai.data?.status ?? "") ||
                  aiNotes.trim().length < 10
                }
                onClick={async () => {
                  setAiBusy(true);
                  setAiError("");
                  try {
                    const draft = await apiClient<{ id: string }>(
                      "/productivity/ai-drafts",
                      {
                        method: "POST",
                        body: JSON.stringify({ notes: aiNotes }),
                      },
                    );
                    setAiId(draft.id);
                    void queryClient.invalidateQueries({
                      queryKey: ["ai-issue-draft", draft.id],
                    });
                  } catch (e) {
                    setAiError(
                      e instanceof Error ? e.message : "Drafting failed.",
                    );
                  } finally {
                    setAiBusy(false);
                  }
                }}
              >
                Draft issue
              </Button>
              {aiId &&
                ["QUEUED", "PROCESSING"].includes(
                  ai.data?.status ?? "QUEUED",
                ) && (
                  <p role="status" className="mt-3 text-sm">
                    Preparing your draft…
                  </p>
                )}
              {(aiError || ai.isError || ai.data?.errorMessage) && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  {aiError || ai.error?.message || ai.data?.errorMessage}
                </p>
              )}
              {ai.data?.status === "READY" && ai.data.result && (
                <div className="mt-4 space-y-3">
                  <p className="text-sm font-medium">{ai.data.result.title}</p>
                  <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                    {ai.data.result.description}
                  </p>
                  <details>
                    <summary className="cursor-pointer text-xs">
                      Review supplied evidence
                    </summary>
                    {ai.data.result.evidence.map((item) => (
                      <p
                        className="mt-2 whitespace-pre-wrap text-xs leading-5"
                        key={item.id}
                      >
                        {item.text}
                      </p>
                    ))}
                  </details>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      if (ai.data?.result) {
                        form.setValue("title", ai.data.result.title, {
                          shouldDirty: true,
                        });
                        form.setValue(
                          "description",
                          ai.data.result.description,
                          { shouldDirty: true },
                        );
                        toast.success(
                          "Draft added to the form. Review it before creating the issue.",
                        );
                      }
                    }}
                  >
                    Use draft in form
                  </Button>
                </div>
              )}
            </details>
          )}
          <div className="space-y-2">
            <label htmlFor="incident-title" className="text-sm font-medium">
              Title <span aria-hidden="true">*</span>
            </label>
            <Input
              id="incident-title"
              autoFocus
              aria-invalid={Boolean(form.formState.errors.title)}
              aria-describedby={
                form.formState.errors.title ? "incident-title-error" : undefined
              }
              disabled={pending}
              {...form.register("title")}
            />
            {form.formState.errors.title && (
              <p
                id="incident-title-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {form.formState.errors.title.message}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label
              htmlFor="incident-description"
              className="text-sm font-medium"
            >
              Description
            </label>
            <Textarea
              id="incident-description"
              rows={5}
              disabled={pending}
              {...form.register("description")}
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="incident-severity" className="text-sm font-medium">
              Severity
            </label>
            <select
              id="incident-severity"
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
              disabled={pending}
              {...form.register("severity")}
            >
              <option value="">Use default (SEV3)</option>
              <option value="SEV1">SEV1</option>
              <option value="SEV2">SEV2</option>
              <option value="SEV3">SEV3</option>
              <option value="SEV4">SEV4</option>
            </select>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {mode === "create" ? "Create issue" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
