"use client";
import {
  Bell,
  ListTodo,
  Settings,
  LayoutDashboard,
  BookOpen,
  ShieldAlert,
  Users,
  ArrowUpRight,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Brand } from "@/components/brand";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth/auth-context";
const navigation = [
  {
    label: "My Work",
    href: "/work",
    icon: ListTodo,
    detail: "Your daily queue",
  },
  {
    label: "Overview",
    href: "/dashboard",
    icon: LayoutDashboard,
    detail: "What needs attention",
  },
  {
    label: "Issues",
    href: "/incidents",
    icon: ShieldAlert,
    detail: "Issues and responses",
  },
  {
    label: "Notifications",
    href: "/notifications",
    icon: Bell,
    detail: "Your latest updates",
  },
  {
    label: "Insights",
    href: "/insights",
    icon: LayoutDashboard,
    detail: "Workload and bottlenecks",
  },
  {
    label: "Account",
    href: "/settings/account",
    icon: Users,
    detail: "Profile and sessions",
  },
  {
    label: "Workspace tools",
    href: "/settings/tools",
    icon: Settings,
    detail: "Templates and automation",
  },
  {
    label: "Team",
    href: "/settings/team",
    icon: Users,
    detail: "People and permissions",
  },
];
export function Sidebar({
  mobileOpen = false,
  onNavigate,
}: {
  mobileOpen?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const { workspace, isDemo } = useAuth();
  return (
    <aside
      id={mobileOpen ? "mobile-workspace-navigation" : "workspace-navigation"}
      aria-label="Workspace sidebar"
      className={cn(
        "fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-border bg-card lg:flex",
        mobileOpen ? "flex" : "hidden",
      )}
    >
      <div className="flex h-20 items-center justify-between px-6">
        <Link href="/" onClick={onNavigate} aria-label="Tracelorn home">
          <Brand className="text-primary" />
        </Link>
        <button
          onClick={onNavigate}
          aria-label="Close navigation"
          className="rounded-md p-2 text-muted-foreground lg:hidden"
        >
          <X size={18} />
        </button>
      </div>
      <Link
        href={isDemo ? "/settings/team" : "/settings/workspaces"}
        title={workspace?.name}
        onClick={onNavigate}
        className="mx-4 mb-7 block min-h-16 rounded-lg border border-border bg-background px-3 py-3 transition-colors hover:bg-muted"
      >
        <p className="truncate text-sm font-medium">
          {workspace?.name ?? "Your workspace"}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {isDemo ? "Read-only demo" : "Switch or create a workspace"}
        </p>
      </Link>
      <nav
        aria-label="Main navigation"
        className="flex-1 space-y-1 overflow-y-auto px-3"
      >
        {navigation.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-lg px-3 py-3 text-sm",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="size-[18px] shrink-0" strokeWidth={1.7} />
              <span>{item.label}</span>
              {active && (
                <span className="ml-auto size-1.5 rounded-full bg-primary" />
              )}
            </Link>
          );
        })}
        <div className="my-5 border-t border-border" />
        <Link
          href="/guide"
          onClick={onNavigate}
          aria-current={pathname === "/guide" ? "page" : undefined}
          className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <BookOpen size={18} />
          Getting started
        </Link>
      </nav>
      <div className="m-4 rounded-lg bg-muted/60 p-4">
        <p className="text-sm font-medium">
          {isDemo ? "Built by Abdullah" : "Workspace access"}
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {isDemo
            ? "A full-stack portfolio project, from response to recovery."
            : "Invite your team and choose who can view, respond, or administer."}
        </p>
        <Link
          href={isDemo ? "/about" : "/settings/team"}
          onClick={onNavigate}
          className="mt-3 inline-flex items-center gap-2 text-sm text-primary hover:underline"
        >
          {isDemo ? "Engineering case study" : "Manage your team"}
          <ArrowUpRight size={15} />
        </Link>
      </div>
    </aside>
  );
}
