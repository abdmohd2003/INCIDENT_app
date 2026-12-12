"use client";
import { useState } from "react";
import Link from "next/link";
import { Bell, Check, RotateCcw } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import type { IncidentPagination } from "@/api/incidents/types";

type Notification = {
  id: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  incidentId: string | null;
};
export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["notifications", page],
    refetchInterval: 60_000,
    queryFn: () =>
      apiClient<{ data: Notification[]; pagination: IncidentPagination }>(
        `/notifications?page=${page}`,
      ),
  });
  const markRead = useMutation({
    mutationFn: (id: string) =>
      apiClient(`/notifications/${id}/read`, { method: "PATCH" }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["notifications"] }),
    onError: (failure) =>
      toast.error(
        failure instanceof Error
          ? failure.message
          : "Could not update this notification.",
      ),
  });
  return (
    <div className="workspace-page max-w-5xl">
      <header className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium tracking-tight">
            Notifications
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Updates from your issue response workspace.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-label="Refresh notifications"
        >
          <RotateCcw className={isFetching ? "animate-spin" : ""} />
          Refresh
        </Button>
      </header>
      {isLoading ? (
        <p role="status" className="py-12 text-sm text-muted-foreground">
          Loading notifications…
        </p>
      ) : error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 p-6"
        >
          <p>{error.message}</p>
          <Button className="mt-4" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : data?.data.length ? (
        <>
          <p className="mb-3 text-xs text-muted-foreground">
            {data.data.filter((item) => !item.isRead).length} unread on this
            page. Read states are private to your session.
          </p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {data.data.map((item) => (
              <li key={item.id} className="flex gap-3 p-4 sm:p-5">
                <span
                  className={`mt-1 size-2 shrink-0 rounded-full ${item.isRead ? "bg-muted" : "bg-primary"}`}
                  aria-label={item.isRead ? "Read" : "Unread"}
                />
                <div className="min-w-0 flex-1">
                  {item.incidentId ? (
                    <Link
                      className="text-sm leading-6 hover:text-primary hover:underline"
                      href={`/incidents/${item.incidentId}`}
                    >
                      {item.message}
                    </Link>
                  ) : (
                    <p className="text-sm">{item.message}</p>
                  )}
                  <time
                    dateTime={item.createdAt}
                    className="mt-1 block text-xs text-muted-foreground"
                  >
                    {new Date(item.createdAt).toLocaleString()}
                  </time>
                  {!item.isRead && (
                    <Button
                      className="mt-2"
                      variant="ghost"
                      size="sm"
                      disabled={markRead.isPending}
                      onClick={() => markRead.mutate(item.id)}
                    >
                      <Check />
                      Mark as read
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {data.pagination.totalPages > 1 && (
            <nav
              aria-label="Notification pages"
              className="mt-5 flex items-center justify-between gap-3"
            >
              <Button
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <span className="text-sm">
                Page {page} of {data.pagination.totalPages}
              </span>
              <Button
                variant="outline"
                disabled={page >= data.pagination.totalPages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </nav>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-border bg-card p-10 text-center">
          <Bell className="mx-auto mb-4 size-6 text-muted-foreground" />
          <h2 className="font-medium">You’re all caught up</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            New issue updates will appear here.
          </p>
        </div>
      )}
    </div>
  );
}
