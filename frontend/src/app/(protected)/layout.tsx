"use client";

import { useEffect, useState } from "react";

import { AuthGuard } from "@/components/auth/auth-guard";
import dynamic from "next/dynamic";
const CommandPalette = dynamic(
  () =>
    import("@/components/shell/command-palette").then((m) => m.CommandPalette),
  {
    loading: () => (
      <p
        role="status"
        className="fixed bottom-4 right-4 z-50 rounded bg-card p-3 shadow"
      >
        Opening search…
      </p>
    ),
  },
);
import { Header } from "@/components/shell/header";
import { Sidebar } from "@/components/shell/sidebar";
import { Dialog } from "@base-ui/react/dialog";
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
      if (event.key === "Escape") setSidebarOpen(false);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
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
        <Sidebar />
        <Dialog.Root open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <Dialog.Portal>
            <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/60" />
            <Dialog.Popup
              className="fixed inset-y-0 left-0 z-50 w-60 outline-none"
              aria-describedby={undefined}
            >
              <Dialog.Title className="sr-only">
                Workspace navigation
              </Dialog.Title>
              <Sidebar mobileOpen onNavigate={() => setSidebarOpen(false)} />
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>

        <Header
          menuOpen={sidebarOpen}
          onMenuClick={() => setSidebarOpen(true)}
          onSearchClick={() => setCommandOpen(true)}
        />

        {isDemo && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-primary/5 px-4 py-3 text-xs text-muted-foreground lg:ml-60">
            <p>
              Public demo · Fictional issues. Explore freely; issue data is
              read-only.
            </p>
            <Link href="/guide" className="text-primary hover:underline">
              First visit? Start here
            </Link>
          </div>
        )}

        <main
          id="workspace-content"
          tabIndex={-1}
          className="min-h-[calc(100vh-5rem)] lg:ml-60"
        >
          {children}
        </main>

        {commandOpen && (
          <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
        )}
      </div>
    </AuthGuard>
  );
}
