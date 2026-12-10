import { cn } from "@/lib/utils";
export type IncidentSeverity = "SEV1" | "SEV2" | "SEV3" | "SEV4";
export const SEVERITY_LABELS: Record<IncidentSeverity, string> = {
  SEV1: "Critical",
  SEV2: "High",
  SEV3: "Medium",
  SEV4: "Low",
};
const colors = {
  SEV1: "border-red-600/20 bg-red-500/10 text-red-700 dark:text-red-300",
  SEV2: "border-orange-600/20 bg-orange-500/10 text-orange-800 dark:text-orange-300",
  SEV3: "border-amber-600/20 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  SEV4: "border-border bg-muted text-muted-foreground",
};
export function SeverityBadge({
  severity,
  className,
}: {
  severity: IncidentSeverity;
  className?: string;
}) {
  return (
    <span
      title={`${SEVERITY_LABELS[severity]} severity (${severity})`}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-1 text-xs font-medium",
        colors[severity],
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {SEVERITY_LABELS[severity]}
      <span className="font-normal opacity-80">{severity}</span>
    </span>
  );
}
