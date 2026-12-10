import Link from "next/link";
export default function NotFound() {
  return <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6"><p className="text-sm text-muted-foreground">404</p><h1 className="mt-3 text-3xl font-semibold tracking-tight">This page isn’t here.</h1><p className="mt-4 text-sm leading-6 text-muted-foreground">The link may have changed. Return to the project overview to enter the demo.</p><Link href="/" className="mt-6 w-fit rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground">Project overview</Link></main>;
}
