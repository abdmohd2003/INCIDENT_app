"use client";

// The fixed, fourteen-day series does not need a general-purpose chart runtime.
export function DailyIssueChart({
  daily,
}: {
  daily: { date: string; count: number }[];
}) {
  const max = Math.max(1, ...daily.map((day) => day.count));
  const format = (date: string) =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return (
    <div className="h-full">
      <div className="flex h-[calc(100%-1.75rem)] items-end gap-1 border-b border-border px-1 sm:gap-2">
        {daily.map((day) => (
          <div
            key={day.date}
            tabIndex={0}
            aria-label={`${format(day.date)}: ${day.count} issues`}
            className="group relative flex h-full min-w-0 flex-1 items-end justify-center outline-offset-2"
          >
            <div
              className="w-full max-w-7 rounded-t-sm bg-primary"
              style={{ height: `${(day.count / max) * 100}%` }}
            />
            <span className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded border border-border bg-card px-2 py-1 text-xs shadow group-hover:block group-focus-visible:block">
              {format(day.date)}: {day.count}
            </span>
          </div>
        ))}
      </div>
      <div
        className="mt-2 flex justify-between text-xs text-muted-foreground"
        aria-hidden="true"
      >
        <span>{daily[0] && format(daily[0].date)}</span>
        <span>
          Peak: {max === 1 && daily.every((d) => d.count === 0) ? 0 : max}
        </span>
        <span>{daily.length > 0 && format(daily[daily.length - 1].date)}</span>
      </div>
      <table className="sr-only">
        <caption>Issues created per day (UTC)</caption>
        <thead>
          <tr>
            <th>Date</th>
            <th>Issues</th>
          </tr>
        </thead>
        <tbody>
          {daily.map((day) => (
            <tr key={day.date}>
              <td>{day.date}</td>
              <td>{day.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
