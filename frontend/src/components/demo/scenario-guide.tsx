"use client";
import Link from "next/link";
import { useAuth } from "@/lib/auth/auth-context";
import { DEMO_SCENARIO_PATH } from "@/lib/project";
export function ScenarioGuide() {
  const { isDemo } = useAuth();
  if (!isDemo) return null;
  return <section aria-labelledby="scenario-title" className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-primary/25 bg-primary/5 p-5">
    <div><h2 id="scenario-title" className="font-medium">Follow a checkout outage from declaration to recovery</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">Open the resolved sample incident to see who responded, what they found, and how the recovery was recorded.</p></div>
    <Link className="inline-flex shrink-0 rounded-md border border-primary/30 px-4 py-2 text-sm font-medium text-primary hover:bg-primary/10" href={DEMO_SCENARIO_PATH}>Follow the response</Link>
  </section>;
}
