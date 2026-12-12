"use client";

import type { ReactNode } from "react";

import { useAuth } from "@/lib/auth/auth-context";
import { RealtimeProvider } from "./realtime-provider";

export function AuthenticatedRealtimeProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { user, workspace } = useAuth();

  return (
    <RealtimeProvider key={`${user?.id}:${workspace?.id}`} userId={user?.id ?? null}>
      {children}
    </RealtimeProvider>
  );
}
