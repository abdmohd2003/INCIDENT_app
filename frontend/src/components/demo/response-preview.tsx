"use client";
import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Check, CheckCircle2, MessageSquare } from "lucide-react";
import styles from "@/app/page.module.css";
const chapters = [
  {
    label: "Investigate",
    time: "+14 min",
    title: "Find the contributing change",
    note: "The error spike lines up with payment release v2.8.1. Investigating the new timeout configuration.",
    author: "Jordan Ellis",
    status: "Investigating",
    caption: "The team connects the symptoms to a release.",
  },
  {
    label: "Recover",
    time: "+32 min",
    title: "Roll back. Verify recovery.",
    note: "Rollback complete; monitoring recovery. Checkout errors are returning to normal.",
    author: "Sam Chen",
    status: "Resolving",
    caption: "A rollback is recorded while the team verifies recovery.",
  },
  {
    label: "Resolve",
    time: "+47 min",
    title: "Close with the context intact",
    note: "Checkout has recovered. The status changes and responder notes remain in the incident timeline.",
    author: "Sam Chen",
    status: "Resolved",
    caption: "The record stays available for the next review.",
  },
];
export function ResponsePreview() {
  const [chapter, setChapter] = useState(0);
  const reduced = useReducedMotion();
  const item = chapters[chapter];
  return (
    <div
      className={styles.preview}
      aria-label="Interactive preview of a fictional checkout incident"
    >
      <div className={styles.previewHeader}>
        <span className={styles.previewBrand}>
          <span className={styles.statusDot} /> Response walkthrough
        </span>
        <span>Fictional incident</span>
      </div>
      <div className={styles.previewBody}>
        <div className={styles.previewMeta}>
          <span className={styles.severity}>Critical · SEV1</span>
          <span>Checkout</span>
        </div>
        <h2>Checkout errors after a payment release</h2>
        <div
          className={styles.responseTrack}
          aria-label={`Preview status: ${item.status}`}
        >
          {["Open", "Investigating", "Resolving", "Resolved"].map(
            (label, i) => (
              <div
                key={label}
                className={i <= chapter + 1 ? styles.stepDone : ""}
              >
                <span>{i < chapter + 1 ? <Check size={12} /> : i + 1}</span>
                <small>{label}</small>
              </div>
            ),
          )}
        </div>
        <div
          className={styles.chapterTabs}
          role="group"
          aria-label="Choose a walkthrough stage"
        >
          {chapters.map((step, i) => (
            <button
              type="button"
              key={step.label}
              aria-pressed={chapter === i}
              onClick={() => setChapter(i)}
            >
              {chapter === i && (
                <motion.span
                  className={styles.tabIndicator}
                  layoutId="chapter-indicator"
                  transition={{ duration: reduced ? 0 : 0.24 }}
                />
              )}
              <span>{step.label}</span>
            </button>
          ))}
        </div>
        <div className={styles.chapterStage}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={chapter}
              initial={{ opacity: 0, x: reduced ? 0 : 8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: reduced ? 0 : -8 }}
              transition={{ duration: reduced ? 0 : 0.14 }}
            >
              <div className={styles.chapterTitle}>
                <h3>{item.title}</h3>
                <time>{item.time}</time>
              </div>
              <div className={styles.note}>
                <span className={styles.avatar}>
                  {item.author
                    .split(" ")
                    .map((n) => n[0])
                    .join("")}
                </span>
                <div>
                  <strong>{item.author}</strong>
                  <p>{item.note}</p>
                  <span className={styles.noteMeta}>
                    <MessageSquare size={12} /> Responder note
                  </span>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
        <div className={styles.outcome} aria-live="polite">
          <CheckCircle2 size={16} />
          <p>{item.caption}</p>
        </div>
      </div>
      <div className={styles.previewFooter}>
        <span>One incident. Every decision in context.</span>
        <ArrowRight size={16} />
      </div>
    </div>
  );
}
