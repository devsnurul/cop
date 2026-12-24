"use client";

import type { OrganizationDetails, Permission } from "@cop/contracts";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, use, type ReactNode } from "react";
import type { ZodType } from "zod";
import { Failure, Loading, PageHeading } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { callApi, codeOf } from "@/lib/api";
import { findPage } from "@/lib/navigation";
import { useIds } from "@/lib/path";
import { useAccess, useMe } from "@/lib/session";

type Current = {
  organization: OrganizationDetails;
  userId: string;
  /** Only decides what to show. The API checks every action itself. */
  can: (permission: Permission) => boolean;
};
const OrganizationContext = createContext<Current | null>(null);

export function useOrganization(): Current {
  const current = use(OrganizationContext);
  if (!current) throw new Error("Use this inside an organization page");
  return current;
}

/** The organization is part of every key, so switching never shows another organization's data. */
export function useOrgQuery<T extends ZodType>(path: string, schema: T, enabled = true) {
  const { organization } = useOrganization();
  return useQuery({
    queryKey: ["organization", organization.id, path],
    queryFn: () => callApi("GET", `/organizations/${organization.id}${path}`, schema),
    enabled,
    retry: (count, error) => codeOf(error) === "UNREACHABLE" && count < 2,
  });
}

export function OrganizationFrame({ children }: { children: ReactNode }) {
  const { orgId, itemId } = useIds();
  const pathname = usePathname();
  const me = useMe();
  const { load, can } = useAccess(orgId);
  if (load.isPending || !me.data) return <Loading page />;
  if (load.isError) {
    const setUp = codeOf(load.error) === "MFA_SETUP_REQUIRED";
    return (
      <>
        <Failure error={load.error} />
        <Button asChild variant="outline">
          <Link href={setUp ? "/security" : "/organizations"}>{setUp ? "Set up 2FA" : "Back to your organizations"}</Link>
        </Button>
      </>
    );
  }
  const page = findPage(pathname.slice(`/organizations/${orgId}`.length));
  return (
    <OrganizationContext value={{ organization: load.data.organization, userId: me.data.id, can }}>
      {page && <PageHeading title={(itemId && page.item) || page.label} about={itemId ? undefined : page.about} />}
      {children}
    </OrganizationContext>
  );
}
