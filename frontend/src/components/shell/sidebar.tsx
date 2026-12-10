"use client";
import {
  Bell,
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
const navigation = [
  {
    label: "Overview",
    href: "/dashboard",
    icon: LayoutDashboard,
    detail: "What needs attention",
  },
  {
    label: "Incidents",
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
      <div className="mx-4 mb-7 rounded-lg border border-border bg-background px-3 py-3">
        <p className="text-sm font-medium">Commerce workspace</p>
        <p className="mt-1 text-xs text-muted-foreground">Incident response</p>
      </div>
      <nav aria-label="Main navigation" className="flex-1 space-y-1 px-3">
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
        <p className="text-sm font-medium">Built by Abdullah</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          A full-stack portfolio project, from response to recovery.
        </p>
        <Link
          href="/about"
          onClick={onNavigate}
          className="mt-3 inline-flex items-center gap-2 text-sm text-primary hover:underline"
        >
          Engineering case study
          <ArrowUpRight size={15} />
        </Link>
      </div>
    </aside>
  );
}
