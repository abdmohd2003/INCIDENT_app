"use client";
import Link from "next/link";
import { ArrowRight, Route } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";
import { DEMO_SCENARIO_PATH } from "@/lib/project";
export function ScenarioGuide() {
  const { isDemo } = useAuth();
  if (!isDemo) return null;
  return (
    <section
      aria-labelledby="scenario-title"
      className="grid gap-6 rounded-xl border border-border bg-card p-6 md:grid-cols-[1fr_auto] md:items-center"
    >
      <div className="flex items-start gap-4">
        <Route className="mt-1 hidden size-6 shrink-0 text-primary sm:block" />
        <div>
          <h2 id="scenario-title" className="text-lg font-medium">
            First visit? Follow one response.
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
            A payment release breaks checkout. Follow the team from the first
            report to recovery, with every decision in the timeline.
          </p>
          <Link
            href="/guide"
            className="mt-3 inline-block text-sm text-primary hover:underline"
          >
            Learn the basics of incident response
          </Link>
        </div>
      </div>
      <Link
        className="inline-flex items-center justify-center gap-3 rounded-lg bg-primary px-4 py-3 text-sm font-medium text-primary-foreground hover:opacity-90"
        href={DEMO_SCENARIO_PATH}
      >
        Follow the response
        <ArrowRight size={16} />
      </Link>
    </section>
  );
}
