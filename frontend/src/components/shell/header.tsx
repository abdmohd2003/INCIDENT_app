"use client";

import { LogOut, Menu, Search } from "lucide-react";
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

type HeaderProps = {
  onMenuClick: () => void;
  onSearchClick: () => void;
};

export function Header({
  onMenuClick,
  onSearchClick,
}: HeaderProps) {
  const { user, rolePreview, setRolePreview } = useAuth();
  const logout = useLogout();
  const displayName = user?.name || user?.email || "Account";
  const roleOptions: AuthRole[] = ["ADMIN", "RESPONDER", "VIEWER"];

  return (
    <header className="glass sticky top-0 z-30 flex h-14 items-center justify-between px-4 lg:ml-16">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={onMenuClick}
          aria-label="Open navigation"
        >
          <Menu className="size-5" />
        </Button>

        <button
          type="button"
          onClick={onSearchClick}
          className="flex h-9 items-center gap-2 rounded-md border border-border bg-background/50 px-3 text-sm text-muted-foreground transition-ui hover:text-foreground"
        >
          <Search className="size-4" />

          <span className="hidden sm:inline">
            Search
          </span>

          <kbd className="ml-2 hidden rounded border border-border px-1.5 py-0.5 font-mono text-[10px] sm:inline">
            ⌘K
          </kbd>
        </button>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden text-xs text-muted-foreground sm:block">
          Incident Management
        </div>
        {process.env.NODE_ENV !== "production" && user && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Preview role"
                />
              }
            >
              {rolePreview ? `Preview: ${rolePreview}` : `Role: ${user.role}`}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  UI preview only; permissions unchanged
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup
                value={rolePreview ?? user.role}
                onValueChange={(value) => {
                  const selectedRole = roleOptions.find((role) => role === value);
                  if (selectedRole) {
                    setRolePreview(selectedRole);
                  }
                }}
              >
                {roleOptions.map((role) => (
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
            render={<Button variant="ghost" size="icon" aria-label="Account menu" />}
          >
            <span className="flex size-8 items-center justify-center rounded-full border border-border bg-muted font-mono text-xs font-semibold text-foreground">
              {displayName.slice(0, 1).toUpperCase()}
            </span>
          </DropdownMenuTrigger>
          {/* <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>
              <span className="block truncate">{displayName}</span>
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                {user?.role ?? ""}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={logout} variant="destructive">
              <LogOut />Log out
            </DropdownMenuItem>
          </DropdownMenuContent> */}
          <DropdownMenuContent align="end" className="w-56">
  <DropdownMenuGroup>
    <DropdownMenuLabel>
      <span className="block truncate">{displayName}</span>
      <span className="mt-1 block truncate text-xs font-normal text-muted-foreground">
        {user?.email ?? ""}
      </span>
      <span className="mt-1 inline-flex rounded-md border border-border px-2 py-0.5 text-[10px] font-semibold tracking-wide text-foreground">
        {user?.role ?? "Role unavailable"}
      </span>
    </DropdownMenuLabel>
  </DropdownMenuGroup>

  <DropdownMenuSeparator />

  <DropdownMenuItem onClick={logout} variant="destructive">
    <LogOut />
    Log out
  </DropdownMenuItem>
</DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}