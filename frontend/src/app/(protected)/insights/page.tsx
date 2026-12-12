"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
type Insights = {
  overdue: number;
  blocked: number;
  unassigned: number;
  olderThanSevenDays: number;
  acknowledgementMinutes: number | null;
  reopenEvents: number;
  oldest: {
    id: string;
    number: number | null;
    title: string;
    createdAt: string;
  }[];
  workload: { userId: string | null; name: string; count: number }[];
};
export default function InsightsPage() {
  const query = useQuery({
    queryKey: ["productivity-insights"],
    queryFn: () => apiClient<Insights>("/productivity/insights"),
    refetchInterval: 60_000,
  });
  const data = query.data;
  return (
    <div className="workspace-page space-y-7">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Insights</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          See where work is waiting and who needs support.
        </p>
      </header>
      {query.isError && (
        <p role="alert" className="text-destructive">
          {query.error.message}
        </p>
      )}
      {query.isLoading && <p role="status">Loading workspace insights…</p>}
      {data && (
        <>
          <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[
              { name: "Overdue", value: data.overdue },
              { name: "Blocked", value: data.blocked },
              { name: "Unassigned active", value: data.unassigned },
              {
                name: "Open longer than seven days",
                value: data.olderThanSevenDays,
              },
              {
                name: "Average first acknowledgement",
                value:
                  data.acknowledgementMinutes === null
                    ? "No data"
                    : `${Math.round(data.acknowledgementMinutes)} min`,
              },
              { name: "Reopen events", value: data.reopenEvents },
            ].map((item) => (
              <div
                key={item.name}
                className="rounded-lg border border-border bg-card p-5"
              >
                <dt className="text-sm text-muted-foreground">{item.name}</dt>
                <dd className="mt-3 text-3xl font-semibold tracking-tight">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-xs leading-5 text-muted-foreground">
            Acknowledgement is the first recorded status change. Reopen events
            count each reopening, including repeated reopenings of the same
            issue.
          </p>
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-lg border border-border bg-card p-5">
              <h2 className="font-semibold">Active workload</h2>
              <ul className="mt-3 divide-y divide-border">
                {data.workload.map((item) => (
                  <li
                    key={item.userId ?? "unassigned"}
                    className="flex justify-between gap-4 py-3 text-sm"
                  >
                    <span>{item.name}</span>
                    <strong>{item.count}</strong>
                  </li>
                ))}
              </ul>
              {!data.workload.length && (
                <p className="mt-4 text-sm text-muted-foreground">
                  No active issues.
                </p>
              )}
            </section>
            <section className="rounded-lg border border-border bg-card p-5">
              <h2 className="font-semibold">Oldest active issues</h2>
              <ul className="mt-3 divide-y divide-border">
                {data.oldest.map((issue) => (
                  <li key={issue.id} className="py-3">
                    <Link
                      className="break-words text-sm text-primary hover:underline"
                      href={`/incidents/${issue.id}`}
                    >
                      {issue.number ? `TRC-${issue.number} ` : ""}
                      {issue.title}
                    </Link>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Opened {new Date(issue.createdAt).toLocaleDateString()}
                    </p>
                  </li>
                ))}
              </ul>
              {!data.oldest.length && (
                <p className="mt-4 text-sm text-muted-foreground">
                  Your active queue is clear.
                </p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
