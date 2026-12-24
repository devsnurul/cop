import type { Metadata } from "next";

/** Set SITE_URL when building for another address. Only the build reads it. */
export const SITE_URL = (process.env.SITE_URL || "https://cop-web-production.devs-nirimon.workers.dev").replace(/\/+$/, "");
export const IS_STAGING = SITE_URL.includes("staging");
export const SITE_NAME = "Joint Venture";
export const DESCRIPTION = "Shared records for investment groups in Bangladesh: who paid in, where the money is invested, and what each person gets back.";

/** For a page that search engines may list. */
export const publicPage = (title: string, path: string, description: string): Metadata => ({ title, description, alternates: { canonical: path } });
/** For a page that needs an account, or a link from an email. */
export const privatePage = (title: string): Metadata => ({ title, robots: { index: false, follow: false } });
