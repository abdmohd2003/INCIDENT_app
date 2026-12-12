"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";
import { useAuthConfig } from "@/lib/auth/use-auth-config";

export function DemoEntryButton({
  className = "",
  destination = "/dashboard",
  label = "Explore demo",
}: {
  className?: string;
  destination?: string;
  label?: string;
}) {
  const { enterDemo, isAuthenticated, isLoading } = useAuth();
  const config = useAuthConfig();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  async function enter() {
    setPending(true);
    setError("");
    try {
      if (!config.data?.demoEnabled && !isAuthenticated) { router.push(config.data?.registrationEnabled ? "/register" : "/login"); return; }
      if (!isAuthenticated) await enterDemo();
      router.push(destination);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The demo is unavailable. Please try again.",
      );
      setPending(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        className={className}
        disabled={pending || isLoading || config.isPending}
        onClick={() => void enter()}
      >
        {pending ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Opening demo…
          </>
        ) : (
          config.data?.demoEnabled ? label : isAuthenticated ? "Open your workspace" : config.data?.registrationEnabled ? "Create your workspace" : "Sign in to your workspace"
        )}
      </button>
      {error && (
        <p role="alert" className="mt-3 max-w-sm text-sm">
          {error}
        </p>
      )}
    </div>
  );
}

export function HomeAccessNote() {
  const config = useAuthConfig();
  return <span>{config.data?.demoEnabled ? "No signup · Read-only demo · Fictional data" : "Private workspaces · Team roles · Saved issue history"}</span>;
}
