"use client";

import type { Me } from "@cop/contracts";
import { useEffect, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { Failure, Loading, PageHeading, Retry } from "@/components/app-ui";
import { StepUp } from "@/components/step-up";
import { askEarly, codeOf } from "@/lib/api";
import { currentPage, forgetPage, keepPage } from "@/lib/keep";
import { useMe } from "@/lib/session";

const REDIRECTS: Record<string, string> = { UNAUTHENTICATED: "/login", MFA_REQUIRED: "/two-step" };

/** The frame of every private page. Sends people to sign in or to finish 2FA first. */
export function SignedIn({ title, about, children }: { title?: string; about?: string; children: (me: Me) => ReactNode }) {
  askEarly("/users/me", "/organizations");
  const me = useMe();
  const code = codeOf(me.error);
  const redirect = code ? REDIRECTS[code] : undefined;
  useEffect(() => {
    if (redirect) {
      keepPage(currentPage());
      window.location.replace(redirect);
    }
  }, [redirect]);
  const signedIn = me.isSuccess;
  useEffect(() => {
    if (signedIn) forgetPage();
  }, [signedIn]);

  return (
    <AppShell me={me.data} title={title}>
      {title && <PageHeading title={title} about={about} />}
      {me.isPending || redirect ? (
        <Loading page />
      ) : me.isError ? (
        <>
          <Failure error={me.error} />
          <Retry query={me} />
        </>
      ) : (
        <StepUp me={me.data}>{children(me.data)}</StepUp>
      )}
    </AppShell>
  );
}
