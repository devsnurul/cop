import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { DESCRIPTION, IS_STAGING, OPEN_GRAPH, SITE_NAME, SITE_URL } from "@/lib/site";
import { TO_HTTPS } from "@/lib/to-https";
import "./globals.css";

const anek = localFont({ src: "./fonts/anek-latin.woff2", weight: "400 700", variable: "--font-anek" });
// The latin file has no taka sign, so it has a small file of its own.
const taka = localFont({ src: "./fonts/anek-taka.woff2", weight: "400 700", variable: "--font-taka", adjustFontFallback: false, declarations: [{ prop: "unicode-range", value: "U+09F3" }] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}: records for investment groups, clubs and associations`, template: `%s | ${SITE_NAME}` },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  appleWebApp: { title: SITE_NAME },
  openGraph: OPEN_GRAPH,
  twitter: { card: "summary_large_image" },
  ...(IS_STAGING ? { robots: { index: false, follow: false } } : {}),
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f8faf9" }, { media: "(prefers-color-scheme: dark)", color: "#0c1210" }],
};

// Runs before the first paint, so the wrong theme never flashes. React escapes quotes, "<", ">" and "&" here, so it uses none of them.
const THEME = `{
  const page = document.documentElement, system = matchMedia(\`(prefers-color-scheme: dark)\`);
  const apply = () => {
    let choice;
    try { choice = localStorage.getItem(\`theme\`) } catch {}
    page.dataset.theme = choice || (system.matches ? \`dark\` : \`light\`);
  };
  apply();
  system.addEventListener(\`change\`, apply);
  addEventListener(\`storage\`, apply);
  // The theme button works from here, so a page without any other script can have one.
  addEventListener(\`click\`, (event) => {
    if (!event.target.closest(\`[data-switch-theme]\`)) return;
    try { localStorage.setItem(\`theme\`, page.dataset.theme === \`dark\` ? \`light\` : \`dark\`) } catch {}
    apply();
  });
}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${anek.variable} ${taka.variable}`} suppressHydrationWarning>
      <head>
        <script>{TO_HTTPS}</script>
        <script>{THEME}</script>
      </head>
      <body className="bg-background text-foreground min-h-dvh antialiased">{children}</body>
    </html>
  );
}
