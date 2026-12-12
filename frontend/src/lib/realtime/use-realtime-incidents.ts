"use client";

import { apiClient } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/auth-context";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { dashboardStatsKey } from "@/api/dashboard/dashboard";
import { incidentKeys } from "@/hooks/incidents/use-incidents";

import {
  connectSocket,
  disconnectSocket,
  getSocket,
  setConnectionState,
} from "./socket";
import {
  isIncidentRealtimePayload,
  REALTIME_EVENTS,
  type IncidentRealtimePayload,
} from "./event";

export const useRealtimeIncidents = (userId: string | null) => {
  const queryClient = useQueryClient();
  const { workspace } = useAuth();
  const workspaceId = workspace?.id;

  useEffect(() => {
    if (userId && process.env.NEXT_PUBLIC_UPDATE_MODE === "polling") {
      disconnectSocket();
      let revision: string | undefined,
        active = true,
        inFlight = false;
      const controller = new AbortController();
      const poll = async () => {
        if (!active || document.hidden || inFlight) return;
        inFlight = true;
        try {
          const data = await apiClient<{ revision: string }>(
            "/productivity/revision",
            { signal: controller.signal },
          );
          if (!active) return;
          setConnectionState("connected");
          if (revision !== undefined && revision !== data.revision)
            void queryClient.invalidateQueries();
          revision = data.revision;
        } catch {
          if (active) setConnectionState("offline");
        } finally {
          inFlight = false;
        }
      };
      void poll();
      const interval = window.setInterval(() => void poll(), 60_000);
      const visible = () => {
        if (!document.hidden) void poll();
      };
      document.addEventListener("visibilitychange", visible);
      return () => {
        active = false;
        controller.abort();
        window.clearInterval(interval);
        document.removeEventListener("visibilitychange", visible);
      };
    }
    if (!userId || process.env.NEXT_PUBLIC_REALTIME_ENABLED === "false") {
      disconnectSocket();
      return;
    }

    const socket = getSocket();
    let hasConnected = false;

    const invalidateIncidentList = () => {
      void queryClient.invalidateQueries({ queryKey: incidentKeys.lists() });
    };

    const invalidateIncident = (incidentId: string) => {
      void queryClient.invalidateQueries({
        queryKey: incidentKeys.detail(incidentId),
      });
      void queryClient.invalidateQueries({
        queryKey: incidentKeys.timeline(incidentId),
      });
    };

    const invalidateDashboard = () => {
      void queryClient.invalidateQueries({ queryKey: dashboardStatsKey });
    };

    const handleEvent = (
      eventName: string,
      payload: IncidentRealtimePayload,
    ) => {
      invalidateIncidentList();
      invalidateIncident(payload.incidentId);
      invalidateDashboard();
      void queryClient.invalidateQueries({
        queryKey: ["productivity-insights"],
      });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });

      if (eventName === REALTIME_EVENTS.INCIDENT_COMMENT_ADDED) {
        void queryClient.invalidateQueries({
          queryKey: incidentKeys.comments(payload.incidentId),
        });
      }
    };

    const handlers = new Map<string, (payload: unknown) => void>();

    const eventNames = Object.values(REALTIME_EVENTS);
    for (const eventName of eventNames) {
      handlers.set(eventName, (payload: unknown) => {
        if (!isIncidentRealtimePayload(payload)) {
          console.error(`Invalid realtime payload for ${eventName}`, payload);
          return;
        }
        handleEvent(eventName, payload);
      });
    }

    const handleConnect = () => {
      if (hasConnected) {
        void queryClient.invalidateQueries({ queryKey: incidentKeys.all });
        invalidateDashboard();
      }
      hasConnected = true;
    };
    const handleConnectError = (error: Error) => {
      console.error("Realtime connection error:", error.message);
    };

    for (const [eventName, handler] of handlers) {
      socket.on(eventName, handler);
    }
    socket.on("connect", handleConnect);
    socket.on("connect_error", handleConnectError);
    connectSocket();

    return () => {
      for (const [eventName, handler] of handlers) {
        socket.off(eventName, handler);
      }
      socket.off("connect", handleConnect);
      socket.off("connect_error", handleConnectError);
      socket.disconnect();
    };
  }, [userId, workspaceId, queryClient]);
};
