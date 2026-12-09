"use client";

import type { ReactNode } from "react";

import { useRealtimeIncidents } from "@/lib/realtime/use-realtime-incidents";

interface RealtimeProviderProps {
  children: ReactNode;
  userId: string | null;
}

export function RealtimeProvider({
  children,
  userId,
}: RealtimeProviderProps) {
  useRealtimeIncidents(userId);

  return children;
}