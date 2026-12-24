import type { MetadataRoute } from "next";
import { IS_STAGING, SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

// Private pages and the staging site are not blocked here. A crawler must be able to open a page to see its "noindex".
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/api/" }, ...(IS_STAGING ? {} : { sitemap: `${SITE_URL}/sitemap.xml` }) };
}
