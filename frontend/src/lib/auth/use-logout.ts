"use client";

import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useRouter } from "next/navigation";

import { useAuth } from "@/lib/auth/auth-context";

export function useLogout() {
  const { logout } = useAuth();
  const queryClient = useQueryClient();
  const router = useRouter();

  return useCallback(async () => {
    try {
      await logout();
      queryClient.clear();
      router.replace("/");
    } catch {
      toast.error("Could not end the session. Please try again.");
    }
  }, [logout, queryClient, router]);
}