"use client";

import { useCallback } from "react";

import { useAuth } from "@/lib/auth/auth-context";
import type { AuthRole } from "@/lib/auth/session";

export function useCan() {
  const { roleForUi } = useAuth();

  const can = useCallback(
    (roles: AuthRole | AuthRole[]) => {
      if (!roleForUi) {
        return false;
      }

      const allowedRoles = Array.isArray(roles) ? roles : [roles];

      return allowedRoles.includes(roleForUi);
    },
    [roleForUi],
  );

  return {
    can,
    isAdmin: roleForUi === "ADMIN",
    isResponder: roleForUi === "RESPONDER",
    isViewer: roleForUi === "VIEWER",
  };
}