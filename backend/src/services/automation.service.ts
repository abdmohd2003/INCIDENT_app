import type { Prisma, IncidentSeverity } from "@prisma/client";
import { requireAssignee } from "./issue-work.service.js";
export async function automationForCreate(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  severity: IncidentSeverity,
  service?: string | null,
) {
  const rules = await tx.automationRule.findMany({
    where: { workspaceId, enabled: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 20,
  });
  const labels: string[] = [];
  let assignedToId: string | undefined;
  for (const rule of rules) {
    if (
      (rule.severity && rule.severity !== severity) ||
      (rule.service && rule.service !== service)
    )
      continue;
    if (rule.label) labels.push(rule.label);
    if (rule.assigneeId && !assignedToId) {
      // Former or demoted members never regain access through an automation rule.
      try {
        await requireAssignee(tx, workspaceId, rule.assigneeId);
        assignedToId = rule.assigneeId;
      } catch {
        /* A stale rule is skipped. */
      }
    }
  }
  return { labels: [...new Set(labels)].slice(0, 10), assignedToId };
}
