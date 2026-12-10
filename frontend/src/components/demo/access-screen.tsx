import Link from "next/link";
import { Brand } from "@/components/brand";
import { DemoEntryButton } from "./entry-button";
export function DemoAccessScreen({ destination }: { destination?: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-16">
      <section className="w-full max-w-md">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground"
        >
          <Brand />
        </Link>
        <h1 className="mt-8 text-3xl font-semibold tracking-tight">
          Explore the workspace.
        </h1>
        <p className="mt-4 text-sm leading-7 text-muted-foreground">
          Follow a fictional incident through investigation and recovery. No
          account or email needed.
        </p>
        <ul className="my-6 space-y-3 text-sm">
          <li>Read the response timeline and comments.</li>
          <li>Explore the overview, notifications, and team.</li>
          <li>Incident data stays read-only for every visitor.</li>
        </ul>
        <DemoEntryButton
          destination={destination}
          className="inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground disabled:opacity-60"
        />
        <Link
          href="/about"
          className="mt-6 inline-block text-sm text-primary hover:underline"
        >
          Read the engineering case study
        </Link>
      </section>
    </main>
  );
}
