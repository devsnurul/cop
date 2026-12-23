import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Combination of Power",
  description: "Shared investments, managed together.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Each response has its own nonce, so no page can be built ahead of time.
  await connection();
  return (
    <html lang="en">
      <body className="bg-background text-foreground min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
