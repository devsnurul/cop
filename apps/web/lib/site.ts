import type { Metadata } from "next";
import { GUIDES, type Guide } from "./guides";

/** Set SITE_URL when building for another address. Only the build reads it. */
export const SITE_URL = (process.env.SITE_URL || "https://jointventure.space").replace(/\/+$/, "");
export const IS_STAGING = SITE_URL.includes("staging");
export const SITE_NAME = "Joint Venture";
export const SOURCE_URL = "https://github.com/devsnurul/jointventure";
export const DESCRIPTION = "Free, open-source records for investment groups, clubs, somitis and associations in Bangladesh: who paid, who owns what and where the money went.";

/** Until Google approves the sign-in screen. Change the words here when everyone can sign in. */
export const EARLY_ACCESS = {
  en: { button: "Start with Google", note: "Early access: you sign in with Google, and for now that works only for people we have invited." },
  bn: { button: "Google দিয়ে শুরু করুন", note: "এখন আর্লি অ্যাক্সেস চলছে। সাইন ইন করতে হয় Google দিয়ে, আর আপাতত শুধু আমন্ত্রিত ব্যক্তিরাই ঢুকতে পারেন।" },
} as const;

export const OPEN_GRAPH = { type: "website", siteName: SITE_NAME, locale: "en_GB" } as const;

// A page with its own openGraph loses the picture in app/, so it is named again.
const IMAGE = [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Joint Venture. Pool money together. Know who owns what." }];

/** For a page that search engines may list. */
export const publicPage = (title: string, path: string, description: string): Metadata => ({ title, description, alternates: { canonical: path }, openGraph: { ...OPEN_GRAPH, title, description, url: path, images: IMAGE } });
/** For a page that needs an account, or a link from an email. */
export const privatePage = (title: string): Metadata => ({ title, robots: { index: false, follow: false } });
/** For a page in lib/guides.ts. The name of the site is left out of the title, so the words people search for fit. */
export function guidePage(path: Guide["path"]): Metadata {
  const guide = GUIDES.find((g) => g.path === path) as Guide;
  const page = publicPage(guide.title, path, guide.description);
  const twin = "twin" in guide && { [guide.lang]: path, [guide.lang === "bn" ? "en" : "bn"]: guide.twin };
  return {
    ...page, title: { absolute: guide.title }, alternates: { canonical: path, ...(twin ? { languages: twin } : {}) },
    openGraph: { ...page.openGraph, locale: guide.lang === "bn" ? "bn_BD" : "en_GB" },
  };
}
