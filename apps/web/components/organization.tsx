"use client";

import { organizationDetailsSchema, ruleSchema, type OrganizationDetails, type Permission } from "@cop/contracts";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, use, type ReactNode } from "react";
import { z, type ZodType } from "zod";
import { Failure } from "@/components/app-ui";
import { useMe } from "@/components/signed-in";
import { Skeleton } from "@/components/ui/skeleton";
import { callApi, codeOf } from "@/lib/api";
import { useIds } from "@/lib/path";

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

const PAGES: { path: string; label: string; needs: Permission | null }[] = [
  { path: "", label: "Overview", needs: null },
  { path: "/approvals", label: "Approvals", needs: null },
  { path: "/funds", label: "Funds", needs: "fund.read" },
  { path: "/investments", label: "Investments", needs: "investment.read" },
  { path: "/payments", label: "Payments", needs: "contribution.read" },
  { path: "/distributions", label: "Profit sharing", needs: "distribution.read" },
  { path: "/reports", label: "Reports", needs: "report.read" },
  { path: "/accounting", label: "Accounting", needs: "journal_entry.read" },
  { path: "/reconciliation", label: "Bank matching", needs: "payment.reconcile" },
  { path: "/shareholders", label: "Shareholders", needs: "shareholder.read" },
  { path: "/ownership", label: "Ownership", needs: "ownership.read" },
  { path: "/members", label: "Members", needs: "member.read" },
  { path: "/documents", label: "Documents", needs: null },
  { path: "/roles", label: "Roles", needs: "role.read" },
  { path: "/audit", label: "Audit log", needs: "audit_log.read" },
  { path: "/settings", label: "Settings", needs: null },
];

export function OrganizationFrame({ children }: { children: ReactNode }) {
  const { orgId } = useIds();
  const pathname = usePathname();
  const me = useMe();
  const base = `/organizations/${orgId}`;
  const load = useQuery({
    queryKey: ["organization", orgId],
    queryFn: async () => {
      const [organization, rules] = await Promise.all([callApi("GET", base, organizationDetailsSchema), callApi("GET", `${base}/permissions/me`, z.array(ruleSchema))]);
      return { organization, rules };
    },
    retry: false,
  });
  if (load.isPending || !me.data) return <Skeleton role="status" aria-label="Loading" className="h-40 w-full" />;
  if (load.isError) {
    return (
      <>
        <Failure error={load.error} />
        <p>
          <Link href={codeOf(load.error) === "MFA_SETUP_REQUIRED" ? "/security" : "/organizations"} className="underline underline-offset-4">
            {codeOf(load.error) === "MFA_SETUP_REQUIRED" ? "Set up 2FA" : "Back to your organizations"}
          </Link>
        </p>
      </>
    );
  }
  const { organization, rules } = load.data;
  const can = (permission: Permission) => rules.some((rule) => rule.permission === permission && rule.effect === "allow");
  return (
    <OrganizationContext value={{ organization, userId: me.data.id, can }}>
      <h1 className="text-2xl font-semibold tracking-tight">{organization.name}</h1>
      <nav aria-label="Organization" className="flex flex-wrap gap-x-5 gap-y-2 border-b text-sm">
        {PAGES.filter((page) => !page.needs || can(page.needs)).map((page) => {
          const current = page.path === "" ? pathname === base : pathname.startsWith(base + page.path);
          return (
            <Link
              key={page.path}
              href={base + page.path}
              prefetch={false} // Every page has all these links, and the free plan counts each request.
              aria-current={current ? "page" : undefined}
              className={`-mb-px border-b-2 pb-2 ${current ? "border-primary font-medium" : "text-muted-foreground hover:text-foreground border-transparent"}`}
            >
              {page.label}
            </Link>
          );
        })}
      </nav>
      {children}
    </OrganizationContext>
  );
}
