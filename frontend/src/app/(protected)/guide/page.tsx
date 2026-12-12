"use client";
import Link from "next/link";
import { useAuth } from "@/lib/auth/auth-context";
import { ArrowRight } from "lucide-react";
import { DEMO_SCENARIO_PATH } from "@/lib/project";
import {
  SeverityBadge,
  type IncidentSeverity,
} from "@/components/incidents/severity-badge";
import {
  STATUS_DESCRIPTIONS,
  STATUSES,
} from "@/components/incidents/status-stepper";
import { StatusBadge } from "@/components/incidents/status-badge";
export default function GuidePage() {
  const { isDemo } = useAuth();
  return (
    <div className="workspace-page max-w-5xl">
      <header>
        <h1>Getting started</h1>
        <p className="mt-3 max-w-2xl text-sm leading-7 text-muted-foreground">
          An issue is a problem that needs people to work together.
          Tracelorn keeps the issue, its owner, and the response history in one
          place.
        </p>
      </header>
      <section className="workspace-panel p-6">
        <h2 className="text-lg font-medium">
          Your first response, step by step
        </h2>
        <ol className="mt-6 space-y-6">
          {[
            {
              title: "Read what happened",
              body: "Open an issue. Its description explains the issue and its impact on users.",
              href: "/incidents",
              link: "Browse issues",
            },
            {
              title: "See who is responding",
              body: "The assignment shows the person leading the response. Team explains each person’s role and permissions.",
              href: "/settings/team",
              link: "Meet the team",
            },
            {
              title: "Follow the evidence",
              body: "Comments capture responder notes. The timeline records changes, who made them, and when they happened.",
              href: isDemo ? DEMO_SCENARIO_PATH : "/incidents",
              link: isDemo ? "Follow the checkout response" : "Open your issue list",
            },
          ].map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm text-primary">
                {i + 1}
              </span>
              <div>
                <h3 className="font-medium">{step.title}</h3>
                <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
                  {step.body}
                </p>
                <Link
                  href={step.href}
                  className="mt-2 inline-flex items-center gap-2 text-sm text-primary hover:underline"
                >
                  {step.link}
                  <ArrowRight size={14} />
                </Link>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <div className="mt-8 grid items-start gap-8 lg:grid-cols-2">
        <section>
          <h2 className="text-lg font-medium">How serious is it?</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Severity describes impact. A lower number means a more serious
            issue.
          </p>
          <dl className="mt-4 divide-y divide-border">
            {(
              [
                ["SEV1", "Critical service impact; respond first."],
                ["SEV2", "Significant impact that needs prompt attention."],
                [
                  "SEV3",
                  "Limited impact; a smaller part of the service is affected.",
                ],
                ["SEV4", "Low impact; track the issue and plan a response."],
              ] as [IncidentSeverity, string][]
            ).map(([sev, body]) => (
              <div key={sev} className="py-4">
                <dt>
                  <SeverityBadge severity={sev} />
                </dt>
                <dd className="mt-2 text-sm leading-6 text-muted-foreground">
                  {body}
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section>
          <h2 className="text-lg font-medium">What does each status mean?</h2>
          <dl className="mt-4 divide-y divide-border">
            {STATUSES.map((status) => (
              <div key={status} className="py-4">
                <dt>
                  <StatusBadge status={status} />
                </dt>
                <dd className="mt-2 text-sm leading-6 text-muted-foreground">
                  {STATUS_DESCRIPTIONS[status]}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section className="mt-8 rounded-xl bg-muted p-6">
        <h2 className="font-medium">{isDemo ? "Exploring the public demo" : "Working with your team"}</h2>
        <p className="mt-2 max-w-2xl text-sm leading-7 text-muted-foreground">
          {isDemo ? <>All issues and people are fictional. You can search, filter, read
          responses, and mark your own notifications as read. Issue editing
          is reserved for responders and administrators. Your notification read
          state is private to your demo session.</> : <>Create an issue from the issue list, describe the impact, and assign a responder. Admins invite people from Team and choose their access. Use the workspace name in the sidebar to create or switch workspaces. The AI explanation summarizes recorded evidence; check it against the source before acting.</>}
        </p>
        <Link
          href="/dashboard"
          className="mt-4 inline-flex items-center gap-2 text-sm text-primary hover:underline"
        >
          Back to overview
          <ArrowRight size={14} />
        </Link>
      </section>
    </div>
  );
}
