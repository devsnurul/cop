import type { MetadataRoute } from "next";
import { IS_STAGING, SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return IS_STAGING ? [] : ["/", "/register", "/login", "/support"].map((path) => ({ url: SITE_URL + path }));
}
