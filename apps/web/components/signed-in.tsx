"use client";

import type { Me } from "@cop/contracts";
import { useEffect, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { Failure, Loading, PageHeading, Retry, Section } from "@/components/app-ui";
import { StepUp, stepUpMethod } from "@/components/step-up";
import { TwoFactor } from "@/components/two-factor";
import { codeOf } from "@/lib/api";
import { useMe } from "@/lib/session";

const REDIRECTS: Record<string, string> = { UNAUTHENTICATED: "/login", MFA_REQUIRED: "/two-step" };

/** The frame of every private page. Sends people to sign in or to finish 2FA first. */
export function SignedIn({ title, about, children }: { title?: string; about?: string; children: (me: Me) => ReactNode }) {
  const me = useMe();
  const code = codeOf(me.error);
  const redirect = code ? REDIRECTS[code] : undefined;
  useEffect(() => {
    if (redirect) window.location.replace(redirect);
  }, [redirect]);

  return (
    <AppShell me={me.data} title={title}>
      {title && <PageHeading title={title} about={about} />}
      {code === "MFA_SETUP_REQUIRED" ? (
        <Section title="Set up 2FA to continue">
          <TwoFactor enabled={false} codesLeft={0} />
        </Section>
      ) : me.isPending || redirect ? (
        <Loading page />
      ) : me.isError ? (
        <>
          <Failure error={me.error} />
          <Retry query={me} />
        </>
      ) : (
        <StepUp method={stepUpMethod(me.data)}>{children(me.data)}</StepUp>
      )}
    </AppShell>
  );
}
