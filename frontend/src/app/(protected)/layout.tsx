"use client";

import { useEffect, useState } from "react";

import { AuthGuard } from "@/components/auth/auth-guard";
import { CommandPalette } from "@/components/shell/command-palette";
import { Header } from "@/components/shell/header";
import { Sidebar } from "@/components/shell/sidebar";
import { useAuth } from "@/lib/auth/auth-context";
import Link from "next/link";

export default function ProtectedLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const { isDemo } = useAuth();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setCommandOpen(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <AuthGuard>
      <div className="min-h-screen bg-background">
        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            className="fixed inset-0 z-30 bg-black/40 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <Sidebar
          mobileOpen={sidebarOpen}
          onNavigate={() => setSidebarOpen(false)}
        />

        <Header
          onMenuClick={() => setSidebarOpen(true)}
          onSearchClick={() => setCommandOpen(true)}
        />

        {isDemo && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-primary/5 px-4 py-2 text-xs text-muted-foreground lg:ml-16"><p>Public demo. Fictional data, read-only incident access.</p><Link href="/about" className="text-primary hover:underline">About the project</Link></div>}

        <main id="workspace-content" tabIndex={-1} className="min-h-[calc(100vh-3.5rem)] lg:ml-16">
          {children}
        </main>

        <CommandPalette
          open={commandOpen}
          onOpenChange={setCommandOpen}
        />
      </div>
    </AuthGuard>
  );
}
