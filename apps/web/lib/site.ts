import type { Metadata } from "next";

/** Set SITE_URL when building for another address. Only the build reads it. */
export const SITE_URL = (process.env.SITE_URL || "https://jointventure.space").replace(/\/+$/, "");
export const IS_STAGING = SITE_URL.includes("staging");
export const SITE_NAME = "Joint Venture";
export const SOURCE_URL = "https://github.com/devsnurul/cop";
export const DESCRIPTION = "Shared records for investment groups, sports clubs and associations in Bangladesh: who belongs, who paid, and where the money went.";

export const OPEN_GRAPH = { type: "website", siteName: SITE_NAME, locale: "en_GB" } as const;

/** For a page that search engines may list. */
export const publicPage = (title: string, path: string, description: string): Metadata => ({ title, description, alternates: { canonical: path } });
/** For a page that needs an account, or a link from an email. */
export const privatePage = (title: string): Metadata => ({ title, robots: { index: false, follow: false } });
