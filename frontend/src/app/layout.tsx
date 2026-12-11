
import type { ReactNode } from "react";
import type { Metadata } from "next";

import "./globals.css";

import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: { default: "Tracelorn | Issue response workspace", template: "%s | Tracelorn" },
  description: "Track operational issues in private team workspaces, with roles, realtime updates, evidence-linked AI explanations, and an auditable response history.",
  openGraph: { title: "Tracelorn", description: "Private workspaces for issues, people, and response decisions.", type: "website" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
