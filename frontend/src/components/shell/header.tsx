"use client";
import Link from "next/link";
import { useTheme } from "next-themes";
import { LogOut, Menu, Search, Sun, Moon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth/auth-context";
import type { AuthRole } from "@/lib/auth/session";
import { useLogout } from "@/lib/auth/use-logout";
import { ConnectionStatus } from "@/components/realtime/connection-status";

export function Header({
  onMenuClick,
  onSearchClick,
  menuOpen,
}: {
  menuOpen: boolean;
  onMenuClick: () => void;
  onSearchClick: () => void;
}) {
  const { user, isDemo, rolePreview, setRolePreview } = useAuth();
  const logout = useLogout();
  const { resolvedTheme, setTheme } = useTheme();
  const displayName = user?.name || user?.email || "Account";
  const roles: AuthRole[] = ["ADMIN", "RESPONDER", "VIEWER"];
  return (
    <header className="glass sticky top-0 z-30 flex h-20 items-center justify-between gap-3 px-4 lg:ml-60">
      <a
        href="#workspace-content"
        className="sr-only rounded bg-background p-2 focus:not-sr-only"
      >
        Skip to content
      </a>
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={onMenuClick}
          aria-label="Open navigation"
          aria-controls="mobile-workspace-navigation"
          aria-expanded={menuOpen}
        >
          <Menu />
        </Button>
        <button
          type="button"
          onClick={onSearchClick}
          className="flex h-9 items-center gap-2 rounded-md border border-border bg-background/50 px-3 text-sm text-muted-foreground hover:text-foreground"
        >
          <Search className="size-4" />
          <span className="sr-only sm:not-sr-only">Search workspace</span>
          <kbd className="ml-2 hidden rounded border border-border px-1.5 py-0.5 text-[10px] sm:inline">
            ⌘K
          </kbd>
        </button>
      </div>
      <div className="flex items-center gap-3">
        <ConnectionStatus />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Toggle color theme"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          <Sun className="hidden size-4 dark:block" />
          <Moon className="size-4 dark:hidden" />
        </Button>
        {process.env.NODE_ENV !== "production" && user && !isDemo && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="outline" size="sm" aria-label="Preview role" />
              }
            >
              {rolePreview ? `Preview: ${rolePreview}` : `Role: ${user.role}`}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  UI preview; permissions unchanged
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup
                value={rolePreview ?? user.role}
                onValueChange={(value) => {
                  const role = roles.find((item) => item === value);
                  if (role) setRolePreview(role);
                }}
              >
                {roles.map((role) => (
                  <DropdownMenuRadioItem key={role} value={role}>
                    {role}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon" aria-label="Account menu" />
            }
          >
            <span className="flex size-8 items-center justify-center rounded-full border border-border bg-muted text-xs font-semibold">
              {displayName.slice(0, 1).toUpperCase()}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>
                <span className="block truncate">{displayName}</span>
                <span className="mt-1 block truncate text-xs font-normal text-muted-foreground">
                  {user?.email}
                </span>
                <span className="mt-2 block text-xs font-normal">
                  {isDemo ? "Read-only demo" : user?.role}
                </span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link href="/about" />}>
              About this project
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => void logout()}
              variant="destructive"
            >
              <LogOut />
              {isDemo ? "Leave demo" : "Log out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
