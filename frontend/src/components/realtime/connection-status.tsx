"use client";
import { useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getConnectionStatus,
  subscribeConnection,
} from "@/lib/realtime/socket";
export function ConnectionStatus() {
  const status = useSyncExternalStore(
    subscribeConnection,
    getConnectionStatus,
    () => "connecting" as const,
  );
  const queryClient = useQueryClient();
  const polling = process.env.NEXT_PUBLIC_UPDATE_MODE === "polling";
  if (polling)
    return (
      <button
        type="button"
        onClick={() => void queryClient.invalidateQueries()}
        className="text-xs text-muted-foreground hover:text-foreground"
        title="Refresh now. Automatic updates check once a minute while this page is visible."
      >
        {status === "offline"
          ? "Updates paused · refresh"
          : "Auto refresh · 1 min"}
      </button>
    );
  const disabled = process.env.NEXT_PUBLIC_REALTIME_ENABLED === "false";
  if (disabled || status === "offline")
    return (
      <button
        type="button"
        onClick={() => void queryClient.invalidateQueries()}
        className="text-xs text-muted-foreground hover:text-foreground"
        title="Fetch the latest workspace data"
      >
        {disabled ? "Refresh data" : "Live updates paused · refresh"}
      </button>
    );
  return (
    <span
      role="status"
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
    >
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${status === "connected" ? "bg-emerald-500" : "bg-amber-500"}`}
      />
      {status === "connected" ? "Live updates" : "Connecting…"}
    </span>
  );
}
