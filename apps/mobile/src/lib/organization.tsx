import { myOrganizationSchema, organizationDetailsSchema, ruleSchema, type MyOrganization, type OrganizationDetails } from "@cop/contracts";
import { useInfiniteQuery, useQuery, type UseQueryResult } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import { z, type ZodType } from "zod";
import { partsOf, readRules, type Access, type Parts } from "./access";
import { LAST_ORGANIZATION, useApiQuery, useSession } from "./session";

type Current = Access & { organization: OrganizationDetails; parts: Parts };
type Organizations = {
  list: UseQueryResult<MyOrganization[]>;
  /** The one on screen. Null when this person belongs to none. */
  chosen: MyOrganization | null;
  choose: (id: string) => void;
  /** What the person may do in it. */
  load: UseQueryResult<Current>;
};
const OrganizationsContext = createContext<Organizations | null>(null);

export function useOrganizations() {
  const organizations = use(OrganizationsContext);
  if (!organizations) throw new Error("Use this inside OrganizationsProvider");
  return organizations;
}
/** Only for screens that open after the organization has loaded. */
export function useOrganization(): Current {
  const { load } = useOrganizations();
  if (!load.data) throw new Error("Use this inside an organization");
  return load.data;
}

export function OrganizationsProvider({ children }: { children: ReactNode }) {
  const { api } = useSession();
  const list = useApiQuery("/organizations", z.array(myOrganizationSchema));
  const [wanted, setWanted] = useState<string | null>(null);
  const [remembered, setRemembered] = useState(false);
  useEffect(() => {
    void SecureStore.getItemAsync(LAST_ORGANIZATION).catch(() => null).then((id) => {
      setWanted((now) => now ?? id);
      setRemembered(true);
    });
  }, []);
  const chosen = remembered ? (list.data?.find((o) => o.id === wanted) ?? list.data?.find((o) => o.status === "active") ?? list.data?.[0] ?? null) : null;
  const id = chosen?.id ?? "";
  const load = useQuery({
    // The organization is part of every key, so switching never shows another organization's records.
    queryKey: ["organization", id],
    queryFn: async (): Promise<Current> => {
      const [organization, rules] = await Promise.all([
        api.call("GET", `/organizations/${id}`, organizationDetailsSchema),
        api.call("GET", `/organizations/${id}/permissions/me`, z.array(ruleSchema)),
      ]);
      const access = readRules(rules);
      return { organization, ...access, parts: partsOf(organization.features, access) };
    },
    enabled: id !== "",
  });
  const value = useMemo(
    () => ({
      list, chosen, load,
      choose: (next: string) => {
        setWanted(next);
        void SecureStore.setItemAsync(LAST_ORGANIZATION, next);
      },
    }),
    [list, chosen, load],
  );
  return <OrganizationsContext value={value}>{children}</OrganizationsContext>;
}

export function useOrgQuery<T extends ZodType>(path: string, schema: T, enabled = true) {
  const { organization } = useOrganization();
  return useApiQuery(`/organizations/${organization.id}${path}`, schema, enabled);
}

export function useOrgPages<T extends ZodType>(path: string, item: T) {
  const { organization } = useOrganization();
  const { api } = useSession();
  return useInfiniteQuery({
    queryKey: ["pages", organization.id, path],
    queryFn: ({ pageParam }) => api.page(`/organizations/${organization.id}${path}`, item, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    select: (data): z.output<T>[] => data.pages.flatMap((page) => page.items),
  });
}

/** Every page of a list, for a total that must be complete. */
export function useOrgAll<T extends ZodType>(path: string, item: T, enabled = true) {
  const { organization } = useOrganization();
  const { api } = useSession();
  return useQuery({
    queryKey: ["all", organization.id, path],
    queryFn: async () => {
      const found: z.output<T>[] = [];
      let cursor: string | null = null;
      do {
        const page: { items: z.output<T>[]; nextCursor: string | null } = await api.page(`/organizations/${organization.id}${path}`, item, cursor);
        found.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor !== null);
      return found;
    },
    enabled,
  });
}
