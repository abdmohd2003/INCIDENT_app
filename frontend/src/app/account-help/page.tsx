"use client";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { apiClient } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
const subscribe = (callback: () => void) => {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
};
export default function AccountHelpPage() {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash.slice(1),
    () => "",
  );
  const [kind, token] = hash.split(":");
  const link =
    ["reset", "verify"].includes(kind) &&
    /^[A-Za-z0-9_-]{43}$/.test(token ?? "")
      ? { kind, token }
      : null;
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <main className="mx-auto max-w-md space-y-5 px-6 py-16">
      <h1 className="text-2xl font-semibold">
        {link?.kind === "verify"
          ? "Verify your email"
          : link
            ? "Choose a new password"
            : "Recover your account"}
      </h1>
      <p className="text-sm leading-6 text-muted-foreground">
        {link
          ? "This link can be used once and expires after 30 minutes."
          : "Enter your account email. Recovery requires email delivery to be configured by the administrator."}
      </p>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setBusy(true);
          setMessage("");
          try {
            const path =
              link?.kind === "verify"
                ? "/auth/verify-email"
                : link
                  ? "/auth/complete-recovery"
                  : "/auth/recovery";
            await apiClient(path, {
              method: "POST",
              skipAuth: true,
              body: JSON.stringify(
                link
                  ? {
                      token: link.token,
                      ...(link.kind === "reset"
                        ? { password: f.get("password") }
                        : {}),
                    }
                  : { email: f.get("email") },
              ),
            });
            if (link) history.replaceState(null, "", location.pathname);
            setMessage(
              link
                ? "Completed. You can sign in now."
                : "If this account exists, a recovery email has been sent.",
            );
          } catch (e) {
            setMessage(e instanceof Error ? e.message : "Request failed.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {!link && (
          <label className="block space-y-2 text-sm">
            Account email
            <Input name="email" type="email" autoComplete="email" required />
          </label>
        )}
        {link?.kind === "reset" && (
          <label className="block space-y-2 text-sm">
            New password
            <Input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={72}
              required
            />
          </label>
        )}
        <Button type="submit" disabled={busy}>
          {busy
            ? "Working…"
            : link?.kind === "verify"
              ? "Verify email"
              : link
                ? "Reset password"
                : "Send recovery email"}
        </Button>
      </form>
      {message && (
        <p role="status" className="text-sm leading-6">
          {message}
        </p>
      )}
      <Link
        className="inline-block text-sm text-primary hover:underline"
        href="/login"
      >
        Back to sign in
      </Link>
    </main>
  );
}
