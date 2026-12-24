"use client";

import type { OrganizationDetails, Permission } from "@cop/contracts";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import type { ZodType } from "zod";
import { Failure, Loading, PageHeading } from "@/components/app-ui";
import { Button } from "@/components/ui/button";
import { callApi, codeOf, retry } from "@/lib/api";
import { findPage, isAllowed, orgPages } from "@/lib/navigation";
import { useIds } from "@/lib/path";
import { useAccess, useMe } from "@/lib/session";

type Current = {
  organization: OrganizationDetails;
  userId: string;
  /** Only decides what to show. The API checks every action itself. */
  can: (permission: Permission) => boolean;
  /** False for someone who may only see their own records. */
  canAll: (permission: Permission) => boolean;
  setItemTitle: (title: { itemId: string; name: string }) => void;
};
const OrganizationContext = createContext<Current | null>(null);

export function useOrganization(): Current {
  const current = use(OrganizationContext);
  if (!current) throw new Error("Use this inside an organization page");
  return current;
}

/** Shows the name of one item, such as a fund or a team, as the title of its page, once it is loaded. */
export function useItemTitle(name: string | undefined) {
  const { setItemTitle } = useOrganization();
  const { itemId } = useIds();
  useEffect(() => {
    if (name) setItemTitle({ itemId, name });
  }, [itemId, name, setItemTitle]);
}

/** The organization is part of every key, so switching never shows another organization's data. */
export function useOrgQuery<T extends ZodType>(path: string, schema: T, enabled = true) {
  const { organization } = useOrganization();
  return useQuery({
    queryKey: ["organization", organization.id, path],
    queryFn: () => callApi("GET", `/organizations/${organization.id}${path}`, schema),
    enabled,
    retry,
  });
}

function NoAccess({ error }: { error: unknown }) {
  const code = codeOf(error);
  const back = <Button asChild variant="outline"><Link href="/organizations">Back to your organizations</Link></Button>;
  if (code === "MFA_SETUP_REQUIRED") {
    return (
      <>
        <PageHeading title="Turn on 2FA to continue" about="This organization asks every member to use two-factor authentication. It takes about two minutes, and you need a phone." />
        <div className="flex flex-wrap gap-3">
          <Button asChild><Link href="/security">Set up 2FA</Link></Button>
          {back}
        </div>
      </>
    );
  }
  if (code === "ORGANIZATION_SUSPENDED") {
    return <><PageHeading title="This organization is suspended" about="Nobody can open it until it is activated again. Nothing was deleted. For help, ask the people who run this site." />{back}</>;
  }
  if (code === "NOT_FOUND") return <><PageHeading title="Not found" about="This organization doesn't exist, or you are not an active member of it." />{back}</>;
  return <><PageHeading title="This page did not load" /><Failure error={error} />{back}</>;
}

export function OrganizationFrame({ children }: { children: ReactNode }) {
  const { orgId, itemId } = useIds();
  const pathname = usePathname();
  const me = useMe();
  const { load, can, canAll } = useAccess(orgId);
  const [item, setItemTitle] = useState({ itemId: "", name: "" });
  if (load.isPending || !me.data) return <Loading page />;
  if (load.isError) return <NoAccess error={load.error} />;
  const access = { features: load.data.organization.features, can, canAll };
  const page = findPage(pathname.slice(`/organizations/${orgId}`.length), orgPages(access));
  return (
    <OrganizationContext value={{ organization: load.data.organization, userId: me.data.id, can, canAll, setItemTitle }}>
      {page && <PageHeading title={!itemId ? page.label : item.itemId === itemId ? item.name : (page.item ?? page.label)} about={itemId ? undefined : page.about} />}
      {page && !isAllowed(page, access) ? <p className="text-muted-foreground text-sm">Your role doesn&apos;t include this page. An owner or administrator of {load.data.organization.name} can change that.</p> : children}
    </OrganizationContext>
  );
}
