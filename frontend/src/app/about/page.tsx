import Link from "next/link";
import { Brand } from "@/components/brand";
import { DemoEntryButton } from "@/components/demo/entry-button";
import { SOURCE_URL } from "@/lib/project";
import styles from "../page.module.css";
export const metadata = { title: "Engineering case study" };
export default function AboutPage() {
  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.nav}>
          <Link href="/">
            <Brand />
          </Link>
          <a
            href={SOURCE_URL}
            target="_blank"
            rel="noreferrer"
            className="text-sm"
          >
            View source
          </a>
        </header>
        <main className="max-w-3xl py-12 leading-relaxed sm:py-16">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
            An incident response workspace, end to end.
          </h1>
          <p className="mt-6 text-lg leading-8">
            A full-stack project by Abdullah Mohammed. The goal is to make
            incident ownership, response decisions, and recovery visible in one
            place.
          </p>
          <section className="mt-12">
            <h2 className="text-2xl font-semibold tracking-tight">
              The system
            </h2>
            <p className="mt-4 leading-7">
              Next.js serves the interface and a same-origin API proxy. A
              Bun/Express service owns authorization and incident changes.
              PostgreSQL stores incidents, comments, sessions, and their
              history. Socket.IO signals changes to connected clients; a
              separate BullMQ worker handles optional email delivery through
              Redis.
            </p>
            <pre
              aria-label="System architecture"
              className="mt-5 overflow-x-auto rounded-lg border border-border bg-card p-5 text-xs leading-7 sm:text-sm"
            >{`Browser → Next.js → Express API → PostgreSQL
   └── one-use ticket → Socket.IO
                       API → Redis queue → Worker → SMTP`}</pre>
          </section>
          <section className="mt-10">
            <h2 className="text-2xl font-semibold tracking-tight">
              Decisions that matter
            </h2>
            <dl className="mt-5 space-y-6">
              <div>
                <dt className="font-semibold">
                  Save the change and its history together
                </dt>
                <dd className="mt-2 leading-7">
                  Incident operations use database transactions to write the
                  incident and timeline event together. A failed transaction
                  leaves neither half committed.
                </dd>
              </div>
              <div>
                <dt className="font-semibold">
                  Treat realtime events as hints
                </dt>
                <dd className="mt-2 leading-7">
                  Events invalidate query caches. The API remains the source of
                  truth, and reconnecting browsers fetch fresh data instead of
                  depending on missed messages.
                </dd>
              </div>
              <div>
                <dt className="font-semibold">
                  Keep session credentials out of browser storage
                </dt>
                <dd className="mt-2 leading-7">
                  The browser has an HttpOnly cookie. The API validates a
                  hashed, expiring database session. Realtime connections use
                  short-lived, single-use tickets and are disconnected when the
                  session expires or logs out.
                </dd>
              </div>
              <div>
                <dt className="font-semibold">
                  Give the public demo a small permission boundary
                </dt>
                <dd className="mt-2 leading-7">
                  Visitors explore fictional incidents as viewers. Business-data
                  changes, registration, and outbound email are disabled.
                  Notification read states are isolated per session.
                </dd>
              </div>
            </dl>
          </section>
          <section className="mt-10">
            <h2 className="text-2xl font-semibold tracking-tight">
              Verification and limits
            </h2>
            <p className="mt-4 leading-7">
              The repository includes integration tests against real PostgreSQL
              and Redis for demo permissions, session expiry and revocation,
              private notification receipts, and realtime ticket replay. CI also
              checks types, lint, dependency advisories, and production builds.
            </p>
            <p className="mt-4 leading-7">
              This release targets a single shared workspace. Realtime
              broadcasting uses one API instance. Email dispatch remains
              best-effort after the incident transaction; a transactional outbox
              is planned before claiming guaranteed delivery. This is a
              portfolio demo, with no advertised uptime or scale guarantee.
            </p>
          </section>
          <div className="mt-10 flex flex-wrap items-center gap-6">
            <DemoEntryButton className={styles.entry} />
            <a
              href={`${SOURCE_URL}/backend/tests`}
              className="text-sm underline underline-offset-4"
              target="_blank"
              rel="noreferrer"
            >
              Read the tests
            </a>
          </div>
        </main>
        <footer className={styles.footer}>
          <Link href="/">Project overview</Link>
          <span>Fictional incidents. Real implementation.</span>
        </footer>
      </div>
    </div>
  );
}
