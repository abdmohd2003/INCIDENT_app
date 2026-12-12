"use client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Account = {
  user: { name: string; email: string; emailVerifiedAt: string | null };
  preferences: { notifyComments: boolean; notifyAssignments: boolean };
  emailEnabled: boolean;
};
export default function AccountPage() {
  const { isDemo } = useAuth();
  const qc = useQueryClient();
  const account = useQuery({
    queryKey: ["account"],
    queryFn: () => apiClient<Account>("/auth/account"),
  });
  const sessions = useQuery({
    queryKey: ["account-sessions"],
    queryFn: () =>
      apiClient<{
        currentSessionId: string;
        sessions: {
          id: string;
          workspace: { name: string };
          createdAt: string;
          expiresAt: string;
        }[];
      }>("/auth/sessions"),
  });
  const change = useMutation({
    mutationFn: ({
      path,
      method,
      data,
    }: {
      path: string;
      method: string;
      data?: unknown;
    }) =>
      apiClient(path, {
        method,
        ...(data ? { body: JSON.stringify(data) } : {}),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["account"] });
      void qc.invalidateQueries({ queryKey: ["account-sessions"] });
      toast.success("Account updated.");
    },
    onError: (e) => toast.error(e.message),
  });
  const disabled = isDemo || change.isPending;
  return (
    <div className="workspace-page max-w-3xl space-y-7">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Account</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Manage your profile, notifications, and active sessions.
        </p>
      </header>
      {account.isError && (
        <p role="alert" className="text-destructive">
          {account.error.message}
        </p>
      )}
      {account.data && (
        <>
          <form
            key={account.dataUpdatedAt}
            className="space-y-4 rounded-lg border border-border bg-card p-5"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              change.mutate({
                path: "/auth/account",
                method: "PATCH",
                data: {
                  name: f.get("name"),
                  notifyComments: f.has("comments"),
                  notifyAssignments: f.has("assignments"),
                },
              });
            }}
          >
            <h2 className="font-semibold">Profile and notifications</h2>
            <label className="block space-y-2 text-sm">
              Name
              <Input
                name="name"
                defaultValue={account.data.user.name}
                required
                maxLength={100}
                disabled={disabled}
              />
            </label>
            <p className="break-all text-sm">
              {account.data.user.email} ·{" "}
              {account.data.user.emailVerifiedAt ? "Verified" : "Not verified"}
            </p>
            <label className="flex items-center gap-3 text-sm">
              <input
                name="comments"
                type="checkbox"
                defaultChecked={account.data.preferences.notifyComments}
                disabled={disabled}
              />
              Notify me about watched issue comments and mentions
            </label>
            <label className="flex items-center gap-3 text-sm">
              <input
                name="assignments"
                type="checkbox"
                defaultChecked={account.data.preferences.notifyAssignments}
                disabled={disabled}
              />
              Notify me about assignments and overdue issues
            </label>
            <p className="text-xs text-muted-foreground">
              Notification preferences apply to the current workspace.
            </p>
            <Button type="submit" disabled={disabled}>
              Save preferences
            </Button>
          </form>
          <section className="space-y-3 rounded-lg border border-border bg-card p-5">
            <h2 className="font-semibold">Email verification</h2>
            <p className="text-sm text-muted-foreground">
              {account.data.emailEnabled
                ? "A single-use verification link is sent to your account email."
                : "Email delivery is disabled in this installation. Verification and password recovery need configured SMTP delivery."}
            </p>
            <Button
              variant="outline"
              disabled={
                disabled ||
                !account.data.emailEnabled ||
                Boolean(account.data.user.emailVerifiedAt)
              }
              onClick={() =>
                change.mutate({
                  path: "/auth/request-verification",
                  method: "POST",
                })
              }
            >
              Send verification email
            </Button>
          </section>
        </>
      )}
      <form
        className="space-y-4 rounded-lg border border-border bg-card p-5"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const f = new FormData(form);
          change.mutate(
            {
              path: "/auth/change-password",
              method: "POST",
              data: {
                currentPassword: f.get("currentPassword"),
                password: f.get("password"),
              },
            },
            { onSuccess: () => form.reset() },
          );
        }}
      >
        <h2 className="font-semibold">Change password</h2>
        <label className="block space-y-2 text-sm">
          Current password
          <Input
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
            disabled={disabled}
          />
        </label>
        <label className="block space-y-2 text-sm">
          New password
          <Input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={72}
            required
            disabled={disabled}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          At least 12 characters. Other active sessions will be signed out.
        </p>
        <Button type="submit" variant="outline" disabled={disabled}>
          Change password
        </Button>
      </form>
      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="font-semibold">Active sessions</h2>
        {sessions.isError && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {sessions.error.message}
          </p>
        )}
        <ul className="mt-3 divide-y divide-border">
          {sessions.data?.sessions.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-3 py-4"
            >
              <div>
                <p className="text-sm font-medium">
                  {s.workspace.name}
                  {sessions.data.currentSessionId === s.id
                    ? " · This session"
                    : ""}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Started {new Date(s.createdAt).toLocaleString()}
                </p>
              </div>
              {sessions.data.currentSessionId !== s.id && (
                <Button
                  variant="outline"
                  disabled={disabled}
                  onClick={() =>
                    change.mutate({
                      path: `/auth/sessions/${s.id}`,
                      method: "DELETE",
                    })
                  }
                >
                  Sign out session
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
