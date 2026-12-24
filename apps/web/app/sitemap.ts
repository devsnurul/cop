import type { MetadataRoute } from "next";
import { GUIDES } from "@/lib/guides";
import { IS_STAGING, SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return IS_STAGING ? [] : ["/", "/install", ...GUIDES.map((g) => g.path), "/register", "/login", "/support"].map((path) => ({ url: SITE_URL + path }));
}
