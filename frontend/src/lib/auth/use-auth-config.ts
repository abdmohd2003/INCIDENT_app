"use client";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
export function useAuthConfig() {
  return useQuery({ queryKey: ["auth-config"], queryFn: () => apiClient<{ demoEnabled: boolean; registrationEnabled: boolean }>("/auth/config", { skipAuth: true }), staleTime: 60_000, retry: 1 });
}
