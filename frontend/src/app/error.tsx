"use client";
import Link from "next/link";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section role="alert" className="mx-auto max-w-lg px-6 py-20"><h1 className="text-2xl font-semibold">This page couldn’t load.</h1><p className="mt-4 text-sm leading-6 text-muted-foreground">Try loading it again, or return to the project overview.</p><div className="mt-6 flex gap-4"><button type="button" onClick={reset} className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Try again</button><Link href="/" className="px-2 py-2 text-sm underline">Project overview</Link></div></section>;
}
