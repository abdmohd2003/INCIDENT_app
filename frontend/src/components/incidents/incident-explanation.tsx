"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Loader2, ArrowUpRight, RefreshCw } from "lucide-react";
import { motion } from "motion/react";
import {
  getExplanation,
  requestExplanation,
  type ExplanationResponse,
  type ExplanationEvidence,
  type ExplanationFact,
} from "@/api/incidents/explanations";
import { incidentKeys } from "@/hooks/incidents/use-incidents";
import { Button } from "@/components/ui/button";

function evidenceLink(item: ExplanationEvidence) {
  if (item.id === "planning") return "#issue-work";
  if (item.kind === "comment") return `#comment-${item.id}`;
  if (item.kind === "event") return `#event-${item.id}`;
  return "#incident-context";
}

function Fact({
  fact,
  evidence,
}: {
  fact: ExplanationFact;
  evidence: ExplanationEvidence[];
}) {
  return (
    <div>
      <p className="whitespace-pre-wrap wrap-break-word text-sm leading-6 text-muted-foreground">
        {fact.text}
      </p>
      {fact.evidenceIds.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {fact.evidenceIds.map((id) => {
            const item = evidence.find((source) => source.id === id);
            if (!item) return null;
            const label =
              item.id === "planning"
                ? "Plan and tasks"
                : item.kind === "comment"
                  ? "Responder note"
                  : item.kind === "event"
                    ? "Timeline event"
                    : "Issue context";
            return (
              <a
                key={id}
                href={evidenceLink(item)}
                title={item.text}
                className="inline-flex min-h-8 items-center gap-1 text-xs text-primary underline-offset-4 hover:underline"
              >
                {label}
                <ArrowUpRight aria-hidden="true" className="size-3" />
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function IncidentExplanation({ incidentId }: { incidentId: string }) {
  const queryClient = useQueryClient();
  const queryKey = [...incidentKeys.detail(incidentId), "explanation"];
  const query = useQuery({
    queryKey,
    queryFn: () => getExplanation(incidentId),
    retry: false,
    refetchInterval: (state) => {
      const value = state.state.data;
      if (!value?.enabled) return false;
      if (["queued", "processing"].includes(value.status)) {
        return value.record &&
          Date.now() - Date.parse(value.record.createdAt) > 10_000
          ? 5000
          : 2000;
      }
      return !value.workerAvailable ? 5000 : false;
    },
  });
  const mutation = useMutation({
    mutationFn: () => requestExplanation(incidentId),
    onSuccess: async (result) => {
      if (!result.cached) {
        queryClient.setQueryData<ExplanationResponse>(queryKey, (value) =>
          value ? { ...value, status: "queued", record: null } : value,
        );
      }
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const data = query.data;
  const busy =
    mutation.isPending ||
    data?.status === "queued" ||
    data?.status === "processing";
  const result = data?.record?.result;
  const ready = data?.status === "ready" && result;
  const message =
    mutation.error?.message ??
    (data?.status === "failed" ? data.record?.errorMessage : null);
  const label = data?.stale
    ? "Update explanation"
    : data?.status === "failed" || mutation.isError
      ? "Try explanation again"
      : "Explain this issue";

  return (
    <section
      aria-labelledby="incident-explanation-heading"
      className="rounded-lg border border-primary/20 bg-card p-5"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div>
          <h2
            id="incident-explanation-heading"
            className="flex flex-wrap items-center gap-2 font-semibold"
          >
            <FileText aria-hidden="true" className="size-4 text-primary" />
            Issue explained
            {data?.provider === "mock" && (
              <span className="rounded border border-border px-2 py-0.5 text-xs font-normal text-muted-foreground">
                Mock preview
              </span>
            )}
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
            {data?.provider === "mock"
              ? "Test the explanation flow with a sample response built from this record. No AI service is contacted."
              : "Get a plain-language explanation of the impact and response, with links to the original record."}
          </p>
        </div>
        {(!ready || data?.stale) && data?.enabled && (
          <Button
            type="button"
            variant="outline"
            onClick={() => mutation.mutate()}
            disabled={busy || !data.workerAvailable}
            className="shrink-0"
          >
            {busy && (
              <Loader2
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            )}
            {busy
              ? data.status === "processing"
                ? "Generating explanation…"
                : "Explanation queued…"
              : label}
          </Button>
        )}
      </div>

      {query.isPending && (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          Checking explanation availability…
        </p>
      )}
      {query.isError && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center gap-3 text-sm text-destructive"
        >
          {query.error.message}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void query.refetch()}
          >
            Check again
          </Button>
        </div>
      )}
      {data && !data.enabled && (
        <p className="mt-4 text-sm text-muted-foreground">
          Explanations are turned off in this workspace.
        </p>
      )}
      {data?.enabled && !data.workerAvailable && (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          The explanation worker is offline. Saved results remain available; new
          explanations will be available when it reconnects.
        </p>
      )}
      {busy && (
        <p
          role="status"
          aria-live="polite"
          className="mt-4 text-sm text-muted-foreground"
        >
          {data?.status === "processing"
            ? "Reading the issue context and response notes…"
            : "Waiting for the explanation worker…"}{" "}
          You can keep reading this page.
        </p>
      )}
      {message && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {message}
        </p>
      )}
      {data?.stale && (
        <p
          role="status"
          className="mt-4 rounded-md border border-border bg-muted/40 p-3 text-sm"
        >
          The issue has changed. Generate an updated explanation before relying
          on this version.
        </p>
      )}

      {ready && (
        <motion.div
          key={data.record!.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-5 space-y-5 border-t border-border pt-5"
          aria-live="polite"
        >
          <div>
            <h3 className="mb-2 text-sm font-medium">What happened</h3>
            <Fact
              fact={result.explanation.summary}
              evidence={result.evidence}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">Impact</h3>
            <Fact fact={result.explanation.impact} evidence={result.evidence} />
          </div>
          {result.explanation.developments.length > 0 && (
            <div>
              <h3 className="mb-3 text-sm font-medium">
                How the response unfolded
              </h3>
              <ol className="space-y-3 border-l border-border pl-4">
                {result.explanation.developments.map((fact, index) => (
                  <li key={index}>
                    <Fact fact={fact} evidence={result.evidence} />
                  </li>
                ))}
              </ol>
            </div>
          )}
          {result.explanation.unknowns.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-medium">
                What is still unknown
              </h3>
              <ul className="list-disc space-y-1 pl-4 text-sm leading-6 text-muted-foreground">
                {result.explanation.unknowns.map((text, index) => (
                  <li className="wrap-break-word" key={index}>
                    {text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <details className="rounded-md border border-border p-3 text-sm">
            <summary className="cursor-pointer font-medium">
              View the source excerpts
            </summary>
            <ul className="mt-3 space-y-3">
              {result.evidence.map((item) => (
                <li key={item.id} className="border-t border-border pt-3">
                  <a
                    className="text-xs text-primary hover:underline"
                    href={evidenceLink(item)}
                  >
                    {item.kind === "comment"
                      ? "Responder note"
                      : item.kind === "event"
                        ? "Timeline event"
                        : "Issue context"}
                    {item.createdAt
                      ? ` · ${new Date(item.createdAt).toLocaleString()}`
                      : ""}
                  </a>
                  <p className="mt-1 whitespace-pre-wrap wrap-break-word text-xs leading-5 text-muted-foreground">
                    {item.text}
                  </p>
                </li>
              ))}
            </ul>
          </details>
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <p className="wrap-break-word">
              {data.provider === "mock"
                ? "Sample result"
                : "AI-generated · Check against the source record"}{" "}
              · {data.model}
              {data.record?.generatedAt
                ? ` · ${new Date(data.record.generatedAt).toLocaleString()}`
                : ""}
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw aria-hidden="true" />
              Check for changes
            </Button>
          </div>
          {result.truncated && (
            <p className="text-xs leading-5 text-muted-foreground">
              This explanation uses a limited selection of notes and timeline
              entries. Read the full issue record for additional context.
            </p>
          )}
          {result.redacted && (
            <p className="text-xs leading-5 text-muted-foreground">
              Recognizable credentials were removed from the excerpts before
              generating this explanation. Review the original record for
              context.
            </p>
          )}
        </motion.div>
      )}
    </section>
  );
}
