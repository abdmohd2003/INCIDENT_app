import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { IncidentStatus } from "./status-badge";
export const STATUSES: readonly IncidentStatus[] = [
  "OPEN",
  "INVESTIGATING",
  "MITIGATING",
  "RESOLVING",
  "RESOLVED",
];
export const STATUS_DESCRIPTIONS: Record<IncidentStatus, string> = {
  OPEN: "The issue has been reported. A responder needs to assess the impact.",
  INVESTIGATING: "The team is finding the cause and deciding what to do next.",
  MITIGATING: "The team is taking action to reduce the impact on users.",
  RESOLVING:
    "A fix is in place. The team is checking that the service has recovered.",
  RESOLVED:
    "Recovery is confirmed. The response history stays available for review.",
};
const labels: Record<IncidentStatus, string> = {
  OPEN: "Open",
  INVESTIGATING: "Investigating",
  MITIGATING: "Mitigating",
  RESOLVING: "Resolving",
  RESOLVED: "Resolved",
};
export function StatusStepper({
  currentStatus,
  className,
}: {
  currentStatus: IncidentStatus;
  className?: string;
}) {
  const current = STATUSES.indexOf(currentStatus);
  return (
    <section
      className={cn(
        "rounded-xl border border-border bg-card p-5 sm:p-6",
        className,
      )}
      aria-label="Incident status"
    >
      <ol className="grid gap-4 sm:grid-cols-5 sm:gap-2">
        {STATUSES.map((status, i) => (
          <li
            key={status}
            aria-current={i === current ? "step" : undefined}
            className="flex items-center gap-3 sm:flex-col sm:items-start"
          >
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs",
                i <= current
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground",
              )}
            >
              {i < current ? <Check size={14} /> : i + 1}
            </span>
            <span
              className={cn(
                "text-sm",
                i === current
                  ? "font-medium text-primary"
                  : "text-muted-foreground",
              )}
            >
              {labels[status]}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-5 border-t border-border pt-4 text-sm leading-6 text-muted-foreground">
        <strong className="font-medium text-foreground">
          {labels[currentStatus]}:
        </strong>{" "}
        {STATUS_DESCRIPTIONS[currentStatus]}
      </p>
    </section>
  );
}
