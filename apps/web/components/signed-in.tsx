"use client";

import { doneSchema, meSchema, notificationListSchema, type Me } from "@cop/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { Failure, Section } from "@/components/app-ui";
import { StepUp, stepUpMethod } from "@/components/step-up";
import { TwoFactor } from "@/components/two-factor";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { callApi, codeOf, openPage } from "@/lib/api";

const REDIRECTS: Record<string, string> = { UNAUTHENTICATED: "/login", MFA_REQUIRED: "/two-step" };

export const useMe = () =>
  useQuery({
    queryKey: ["me"],
    queryFn: () => callApi("GET", "/users/me", meSchema),
    retry: (count, error) => codeOf(error) === "UNREACHABLE" && count < 2,
  });

/** The frame of every private page. Sends people to sign in or to finish 2FA first. */
export function SignedIn({ title, children }: { title?: string; children: (me: Me) => ReactNode }) {
  const me = useMe();
  const code = codeOf(me.error);
  const redirect = code ? REDIRECTS[code] : undefined;
  useEffect(() => {
    if (redirect) window.location.replace(redirect);
  }, [redirect]);

  return (
    <>
      <header className="border-b">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3 text-sm">
          <Link href="/organizations" className="font-semibold">
            Combination of Power
          </Link>
          <nav aria-label="Main" className="flex flex-1 gap-4">
            <Link href="/organizations" className="hover:underline">
              Organizations
            </Link>
            <Link href="/security" className="hover:underline">
              My account
            </Link>
            {me.data && <Notifications />}
          </nav>
          <SignOut />
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-6 px-6 py-8">
        {title && <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>}
        {code === "MFA_SETUP_REQUIRED" ? (
          <Section title="Set up 2FA to continue">
            <TwoFactor enabled={false} codesLeft={0} />
          </Section>
        ) : me.isPending || redirect ? (
          <div role="status" aria-label="Loading" className="space-y-6">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : me.isError ? (
          <>
            <Failure error={me.error} />
            <Button variant="outline" onClick={() => void me.refetch()}>
              Try again
            </Button>
          </>
        ) : (
          <StepUp method={stepUpMethod(me.data)}>{children(me.data)}</StepUp>
        )}
      </main>
    </>
  );
}

/** The same list as the notifications page, so opening that page needs no second request. */
function Notifications() {
  const list = useQuery({ queryKey: ["notifications"], queryFn: () => callApi("GET", "/notifications", notificationListSchema), refetchInterval: 120_000, retry: false });
  const unread = list.data?.unread ?? 0;
  return (
    <Link href="/notifications" className="hover:underline">
      Notifications{unread > 0 && ` (${unread})`}
    </Link>
  );
}

function SignOut() {
  const signOut = useMutation({ mutationFn: () => callApi("POST", "/auth/logout", doneSchema), onSuccess: () => openPage("/login") });
  return (
    <Button variant="outline" size="sm" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
      {signOut.isError ? "Try to sign out again" : "Sign out"}
    </Button>
  );
}
