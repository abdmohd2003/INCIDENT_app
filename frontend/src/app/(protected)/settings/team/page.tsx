"use client";
import { useUsers } from "@/hooks/incidents/use-incidents";
import { useAuth } from "@/lib/auth/auth-context";
import { Button } from "@/components/ui/button";
import { InvitationsPanel, MemberActions } from "@/components/workspace-members";

const descriptions = {
  ADMIN: "Coordinates the workspace and response",
  RESPONDER: "Creates, investigates, and resolves issues",
  VIEWER: "Follows issues without changing the response",
};
export default function TeamPage() {
  const { data, isLoading, error, refetch } = useUsers();
  const { isDemo, user, workspace } = useAuth();
  return (
    <div className="workspace-page max-w-5xl">
      <h1 className="text-[28px] font-medium tracking-tight">Team</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        People in the issue response workspace.
        {isDemo ? " All names and addresses in this demo are fictional." : ""}
      </p>
      {isLoading ? (
        <p role="status" className="mt-8 text-sm text-muted-foreground">
          Loading team…
        </p>
      ) : error ? (
        <div
          role="alert"
          className="mt-6 rounded-lg border border-destructive/30 p-6"
        >
          <p>{error.message}</p>
          <Button className="mt-4" onClick={() => void refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <ul className="mt-8 divide-y divide-border rounded-xl border border-border bg-card">
          {data?.users.map((member) => (
            <li
              key={member.id}
              className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-4 gap-y-3 p-5 sm:grid-cols-[2.5rem_minmax(0,1fr)_minmax(12rem,auto)]"
            >
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium"
              >
                {member.name
                  .split(" ")
                  .map((part) => part[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {member.name}
                  {member.id === user?.id && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      You
                    </span>
                  )}
                </p>
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  {member.email}
                </p>
                {!isDemo && user?.role === "ADMIN" && member.id !== user.id && <MemberActions key={`${member.id}:${member.role}`} id={member.id} role={member.role} name={member.name} />}
              </div>
              <div className="col-start-2 min-w-0 sm:col-start-auto">
                <p className="text-sm font-medium">
                  {member.role[0] + member.role.slice(1).toLowerCase()}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {descriptions[member.role]}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <section className="mt-8 max-w-2xl">
        <h2 className="font-medium">Who can respond?</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Admins and responders can create and update issues. Viewers can
          read the response and timeline. The API enforces these permissions for
          every request.
        </p>
      </section>
      {!isDemo && user?.role === "ADMIN" && workspace && <InvitationsPanel workspaceId={workspace.id} />}
    </div>
  );
}
