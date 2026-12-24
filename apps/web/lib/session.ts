"use client";

import { currentAnnouncementSchema, meSchema, myOrganizationSchema, notificationListSchema, organizationDetailsSchema, ruleSchema, type Permission } from "@cop/contracts";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { callApi, retry } from "@/lib/api";

export const useMe = () =>
  useQuery({
    queryKey: ["me"],
    queryFn: () => callApi("GET", "/users/me", meSchema),
    retry,
  });

export const useOrganizations = () => useQuery({ queryKey: ["organizations"], queryFn: () => callApi("GET", "/organizations", z.array(myOrganizationSchema)) });

/** The same list as the notifications page, so opening that page needs no second request. */
export const useNotifications = () =>
  useQuery({ queryKey: ["notifications"], queryFn: () => callApi("GET", "/notifications", notificationListSchema), refetchInterval: 120_000, retry: false });

/** What the platform tells this person. It rarely changes, so moving between pages does not ask again. */
export const useAnnouncements = (enabled: boolean) =>
  useQuery({ queryKey: ["announcements"], queryFn: () => callApi("GET", "/announcements", z.array(currentAnnouncementSchema)), enabled, staleTime: 10 * 60_000, retry: false });

/** An organization and what this person may do in it. The shell and the page share one request, sent together with the one for the person. */
export function useAccess(orgId: string) {
  const load = useQuery({
    queryKey: ["organization", orgId],
    queryFn: async () => {
      const base = `/organizations/${orgId}`;
      const [organization, rules] = await Promise.all([callApi("GET", base, organizationDetailsSchema), callApi("GET", `${base}/permissions/me`, z.array(ruleSchema))]);
      return { organization, rules };
    },
    enabled: orgId !== "",
    retry: false,
  });
  /** Only decides what to show. The API checks every action itself. */
  const can = (permission: Permission) => load.data?.rules.some((rule) => rule.permission === permission && rule.effect === "allow") ?? false;
  /** The same, but false for someone who may only see their own records. */
  const canAll = (permission: Permission) => load.data?.rules.some((rule) => rule.permission === permission && rule.effect === "allow" && rule.scopeType === "organization" && !rule.conditions.ownOnly) ?? false;
  return { load, can, canAll };
}
