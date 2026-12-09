
import type { ReactNode } from "react";
import type { Metadata } from "next";

import "./globals.css";

import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: { default: "Incident Management | Full-stack project", template: "%s | Incident Management" },
  description: "Explore a fictional incident response workspace with role permissions, realtime updates, comments, and an auditable response timeline.",
  openGraph: { title: "Incident Management", description: "A full-stack incident response project. Explore the public demo without an account.", type: "website" },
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
