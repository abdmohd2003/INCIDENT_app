import { createHash } from "node:crypto";
import type { Evidence, ExplanationSource } from "./explanation.types.js";
import { redactCredentials } from "./redact.js";

export type SourceIncident = {
  planning?: string;
  id: string;
  title: string;
  description: string | null;
  status: string;
  severity: string;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  assignedToId: string | null;
  comments: { id: string; content: string; createdAt: Date; updatedAt: Date }[];
  events: { id: string; message: string; type: string; createdAt: Date }[];
  _count: { comments: number; events: number };
};

// Exclude structured user/session records and arbitrary client context. Minimize
// recognizable credentials in free text before queueing; redaction is best-effort.
export function buildExplanationSource(incident: SourceIncident) {
  const candidates: Evidence[] = [
    {
      id: "incident",
      kind: "incident",
      text: `${incident.title}. Recorded status: ${incident.status}. Severity: ${incident.severity}.`,
      createdAt: incident.createdAt.toISOString(),
    },
    ...(incident.description
      ? [
          {
            id: "description",
            kind: "description" as const,
            text: incident.description,
            createdAt: null,
          },
        ]
      : []),
    ...(incident.planning
      ? [
          {
            id: "planning",
            kind: "description" as const,
            text: `Recorded planning and resolution: ${incident.planning}`,
            createdAt: null,
          },
        ]
      : []),
    ...incident.comments.map((item) => ({
      id: item.id,
      kind: "comment" as const,
      text: item.content,
      createdAt: item.createdAt.toISOString(),
    })),
    ...incident.events.map((item) => ({
      id: item.id,
      kind: "event" as const,
      text: `${item.type}: ${item.message}`,
      createdAt: item.createdAt.toISOString(),
    })),
  ];
  let budget = 8000;
  let truncated =
    incident._count.comments > incident.comments.length ||
    incident._count.events > incident.events.length;
  const evidence: Evidence[] = [];
  let redacted = false;
  for (const item of candidates) {
    if (budget <= 0) {
      truncated = true;
      break;
    }
    const safe = redactCredentials(item.text);
    redacted ||= safe !== item.text;
    const text = safe.slice(0, Math.min(1200, budget));
    truncated ||= text.length < safe.length;
    evidence.push({ ...item, text });
    budget -= text.length;
  }
  const source: ExplanationSource = {
    incidentId: incident.id,
    title: redactCredentials(incident.title).slice(0, 200),
    status: incident.status,
    severity: incident.severity,
    evidence,
    truncated,
    redacted,
  };
  // Count/latest timestamps catch changes outside the bounded window, including deleted notes.
  const sourceHash = createHash("sha256")
    .update(
      JSON.stringify({
        source,
        updatedAt: incident.updatedAt,
        resolvedAt: incident.resolvedAt,
        assignedToId: incident.assignedToId,
        counts: incident._count,
        commentVersions: incident.comments.map(({ id, updatedAt }) => [
          id,
          updatedAt,
        ]),
      }),
    )
    .digest("hex");
  return { source, sourceHash };
}
