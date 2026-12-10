import Link from "next/link";
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  GitBranch,
  Radio,
  LockKeyhole,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { DemoEntryButton } from "@/components/demo/entry-button";
import { ResponsePreview } from "@/components/demo/response-preview";
import { SOURCE_URL } from "@/lib/project";
import styles from "./page.module.css";
export default function Home() {
  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.nav}>
          <Link href="/" aria-label="Tracelorn home">
            <Brand />
          </Link>
          <nav aria-label="Project navigation" className={styles.links}>
            <Link href="/about">
              The build <ArrowUpRight size={14} />
            </Link>
            <a href={SOURCE_URL} target="_blank" rel="noreferrer">
              Source code <ArrowUpRight size={14} />
            </a>
          </nav>
        </header>
        <main>
          <section className={styles.hero} aria-labelledby="hero-title">
            <div className={styles.intro}>
              <h1 id="hero-title">
                Incident response.
                <br />
                From outage
                <br />
                to <span>resolved.</span>
              </h1>
              <p>
                When a service goes down, the response shouldn’t get lost. Bring
                the issue, the people, and every decision into one shared
                workspace.
              </p>
              <div className={styles.actions}>
                <DemoEntryButton className={styles.entry} />
                <a href="#walkthrough" className={styles.secondary}>
                  See how it works <ArrowDown size={16} />
                </a>
              </div>
              <p className={styles.caption}>
                <Check size={15} /> No signup · Read-only demo · Fictional data
              </p>
            </div>
            <ResponsePreview />
          </section>
          <section
            id="walkthrough"
            className={styles.notes}
            aria-labelledby="engineering-title"
          >
            <div className={styles.sectionHeading}>
              <h2 id="engineering-title">A response you can follow</h2>
              <p>
                New to incident management? An incident is a service problem
                that needs a coordinated response. Start with one checkout
                outage and follow the team through recovery.
              </p>
            </div>
            <ol className={styles.workflow}>
              <li>
                <span>1</span>
                <div>
                  <h3>Understand the impact</h3>
                  <p>
                    See what broke, how serious it is, and who is leading the
                    response.
                  </p>
                </div>
              </li>
              <li>
                <span>2</span>
                <div>
                  <h3>Follow the investigation</h3>
                  <p>
                    Read responder notes and watch the status progress as the
                    team works.
                  </p>
                </div>
              </li>
              <li>
                <span>3</span>
                <div>
                  <h3>Review the recovery</h3>
                  <p>
                    Trace each change in the timeline, with the person and time
                    attached.
                  </p>
                </div>
              </li>
            </ol>
          </section>
          <section className={styles.build} aria-labelledby="build-title">
            <div>
              <h2 id="build-title">The implementation behind the response</h2>
              <Link className={styles.textLink} href="/about">
                Read the engineering case study <ArrowUpRight size={16} />
              </Link>
              <div className={styles.actions}>
                <DemoEntryButton
                  className={styles.entry}
                  label="Open the workspace"
                />
              </div>
            </div>
            <dl className={styles.decisions}>
              <div>
                <dt>
                  <Radio size={18} /> Realtime updates
                </dt>
                <dd>
                  Connected browsers refresh as the response changes.
                  Reconnecting fetches current data again.
                </dd>
              </div>
              <div>
                <dt>
                  <GitBranch size={18} /> Auditable changes
                </dt>
                <dd>
                  Incident changes and timeline entries are saved together in
                  one database transaction.
                </dd>
              </div>
              <div>
                <dt>
                  <LockKeyhole size={18} /> Enforced permissions
                </dt>
                <dd>
                  The API controls access. Demo visitors explore as viewers,
                  with private notification read states.
                </dd>
              </div>
            </dl>
          </section>
        </main>
        <footer className={styles.footer}>
          <p>Designed and built by Abdullah Mohammed</p>
          <span>Tracelorn · Incident response workspace</span>
        </footer>
      </div>
    </div>
  );
}
