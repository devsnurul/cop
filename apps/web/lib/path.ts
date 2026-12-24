"use client";

import { usePathname } from "next/navigation";

/**
 * The IDs in /organizations/<orgId>/<section>/<itemId>. The pages are built once with "_" in place of each ID,
 * so the real ones come from the address and not from Next.js's own parameters.
 */
export function useIds() {
  const [, root, orgId = "", , itemId = ""] = usePathname().split("/");
  return root === "organizations" ? { orgId, itemId } : { orgId: "", itemId: "" };
}
