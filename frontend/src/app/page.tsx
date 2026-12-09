import Link from "next/link";
import { CheckCircle2, ShieldAlert } from "lucide-react";
import { DemoEntryButton } from "@/components/demo/entry-button";
import { SOURCE_URL } from "@/lib/project";
import styles from "./page.module.css";

export default function Home() {
  return <div className={styles.page}>
    <div className={styles.shell}>
      <header className={styles.nav}>
        <Link href="/" className={styles.brand}><ShieldAlert size={24} aria-hidden="true" />Incident Management</Link>
        <nav aria-label="Project navigation" className={styles.links}>
          <Link href="/about">Case study</Link>
          <a href={SOURCE_URL} target="_blank" rel="noreferrer">View source</a>
        </nav>
      </header>
      <main>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.intro}>
            <h1 id="hero-title">When production breaks, keep the response moving.</h1>
            <p>A workspace for the people resolving an incident. Track ownership, follow the response, and keep a clear record of what happened.</p>
            <div className={styles.actions}><DemoEntryButton className={styles.entry} /></div>
            <p className={styles.caption}>No account needed. A read-only workspace with fictional data.</p>
          </div>
          <div className={styles.preview} aria-label="Preview of the fictional checkout incident">
            <div className={styles.previewHeader}><span>Response walkthrough</span><span>Fictional incident</span></div>
            <div className={styles.previewBody}>
              <span className={styles.severity}>SEV1 · Checkout</span>
              <h2>Checkout errors after a payment release</h2>
              <p className={styles.description}>A deployment goes wrong. The team follows the evidence, rolls back, and records the recovery.</p>
              <ol className={styles.timeline}>
                <li><time>+0 min</time><div><strong>Declare and assign</strong><p>Checkout errors reach 18%. Sam takes ownership.</p></div></li>
                <li><time>+14 min</time><div><strong>Find the contributing change</strong><p>Responders correlate the spike with release v2.8.1.</p></div></li>
                <li><time>+32 min</time><div><strong>Roll back and verify</strong><p>The release is reverted. The team watches recovery.</p></div></li>
                <li><time>+47 min</time><div><strong>Resolve with a record</strong><p>Comments and status changes remain in the timeline.</p></div></li>
              </ol>
              <div className={styles.outcome}><CheckCircle2 size={17} aria-hidden="true" /><span>Recovery verified. Every response decision has context.</span></div>
            </div>
          </div>
        </section>
        <section className={styles.notes} aria-labelledby="engineering-title">
          <h2 id="engineering-title">Built around the response.</h2>
          <div className={styles.decisions}>
            <article><h3>One shared view</h3><p>Realtime updates refresh incident details across connected browsers. Reconnecting clients fetch current data again.</p></article>
            <article><h3>A record you can follow</h3><p>Incident changes and their timeline entries are saved together, so the response has an auditable history.</p></article>
            <article><h3>Permissions that hold</h3><p>Roles are enforced by the API. Public visitors can explore the workspace without changing incident data.</p></article>
          </div>
          <Link className={styles.textLink} href="/about">Read the engineering case study</Link>
        </section>
      </main>
      <footer className={styles.footer}>
        <p>A full-stack portfolio project by Abdullah Mohammed.</p>
        <a href={SOURCE_URL} target="_blank" rel="noreferrer">Code, tests, and architecture</a>
      </footer>
    </div>
  </div>;
}
