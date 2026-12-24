"use client";

import { changePasswordSchema, doneSchema, emailSchema, redirectSchema, sessionListSchema, type Me } from "@cop/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyRound, Mail, Monitor, ShieldCheck, Smartphone } from "lucide-react";
import type { ReactNode } from "react";
import { ActionButton, Failure, formatDate, Loaded, SaveForm, Section, useSave } from "@/components/app-ui";
import { Initial } from "@/components/brand";
import { GoogleMark, useProviders } from "@/components/google-button";
import { PanelButton } from "@/components/panel";
import { SignedIn } from "@/components/signed-in";
import { TwoFactor } from "@/components/two-factor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { callApi } from "@/lib/api";
import { deviceName } from "@/lib/device";

export default function Page() {
  return (
    <SignedIn title="My account" about="How you sign in, and where you are signed in.">
      {(me) => (
        <>
          <SignIn me={me} />
          <Section title="Where you are signed in" about="Sign out a device you don't know, then change how you sign in."><Sessions /></Section>
        </>
      )}
    </SignedIn>
  );
}

/** One way to sign in or stay safe: what it is, its state, and what can be done. */
const Row = ({ icon, title, about, state, children }: { icon: ReactNode; title: string; about?: ReactNode; state?: ReactNode; children?: ReactNode }) => (
  <li className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 py-5 first:pt-0 last:pb-0">
    <span aria-hidden className="bg-secondary text-secondary-foreground grid size-9 place-items-center rounded-lg [&_svg]:size-4.5">{icon}</span>
    <div className="min-w-0 space-y-3">
      <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="font-medium">{title}</h3>
        {state}
      </div>
      {about && <p className="text-muted-foreground -mt-2 text-sm break-words">{about}</p>}
      {children}
    </div>
  </li>
);
const State = ({ on, yes, no }: { on: boolean; yes: string; no: string }) => <Badge variant={on ? "success" : "outline"}>{on ? yes : no}</Badge>;

function SignIn({ me }: { me: Me }) {
  const providers = useProviders().data;
  const has = (method: "google" | "password") => me.signInMethods.includes(method);
  return (
    <Section title={me.name} about={me.email} action={<Initial name={me.name} className="size-11 rounded-full text-lg" />}>
      <ul className="divide-y border-t pt-5">
        {(has("google") || providers?.google) && (
          <Row icon={<GoogleMark />} title="Google" state={<State on={has("google")} yes="Connected" no="Not connected" />}>
            <Google linked={has("google")} canRemove={me.signInMethods.length > 1} />
          </Row>
        )}
        {providers?.email && (
          <Row icon={<KeyRound />} title="Password" state={<State on={has("password")} yes="Set" no="Not set" />} about={has("password") ? undefined : 'To add one, sign out and use "Forgot password".'}>
            {has("password") && <ChangePassword />}
          </Row>
        )}
        <Row icon={<ShieldCheck />} title="Two-factor authentication (2FA)" state={<State on={me.mfaEnabled} yes="On" no="Off, optional" />}>
          <TwoFactor enabled={me.mfaEnabled} codesLeft={me.recoveryCodesLeft} />
        </Row>
        <Row icon={<Mail />} title="Email" about={providers?.email ? me.email : `${me.email}. It comes from your Google account and can't be changed here.`}>
          {providers?.email && <ChangeEmail me={me} />}
        </Row>
      </ul>
    </Section>
  );
}

const ChangePassword = () => (
  <PanelButton label="Change password">
    <p className="text-sm">Your other devices are signed out.</p>
    <SaveForm
      schema={changePasswordSchema}
      submitLabel="Change password"
      done="Your password is changed. Your other devices were signed out."
      fields={[
        { name: "currentPassword", label: "Current password", type: "password", autoComplete: "current-password" },
        { name: "newPassword", label: "New password", type: "password", autoComplete: "new-password", hint: "At least 12 characters." },
      ]}
      onSubmit={(values) => callApi("POST", "/auth/password/change", doneSchema, values)}
    />
  </PanelButton>
);

function Google({ linked, canRemove }: { linked: boolean; canRemove: boolean }) {
  const save = useSave();
  const link = useMutation({
    mutationFn: () => save(() => callApi("POST", "/auth/google/link", redirectSchema)),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  if (linked) {
    if (!canRemove) return <p className="text-muted-foreground -mt-2 text-sm">This is your only way to sign in, so it can&apos;t be removed.</p>;
    return <ActionButton label="Remove" about="Google" confirm="Remove Google? Then you can sign in only with your password." run={() => callApi("POST", "/auth/google/unlink", doneSchema)} />;
  }
  return (
    <>
      <Failure error={link.error} />
      <Button variant="outline" size="sm" disabled={link.isPending || link.isSuccess} onClick={() => link.mutate()}>Connect Google</Button>
    </>
  );
}

const ChangeEmail = ({ me }: { me: Me }) => (
  <>
    {me.pendingEmail && (
      <p role="status" className="text-sm">
        It changes to {me.pendingEmail} 72 hours after you asked, once you open the link we sent there. A link to cancel is in your current inbox.
      </p>
    )}
    <PanelButton label="Change email">
      <p className="text-sm">We send a link to the new address and a link to cancel to the current one. The change happens after 72 hours.</p>
      <SaveForm
        schema={emailSchema}
        submitLabel="Change email"
        done="Open the link we sent to the new address."
        fields={[{ name: "email", label: "New email", type: "email", autoComplete: "email" }]}
        onSubmit={(values) => callApi("POST", "/auth/email-change/request", doneSchema, values)}
      />
    </PanelButton>
  </>
);

function Sessions() {
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => callApi("GET", "/users/me/sessions", sessionListSchema) });
  return (
    <Loaded query={sessions}>
      {(list) => (
        <ul className="divide-y">
          {list.map((session) => {
            const Icon = /iPhone|Android/.test(session.userAgent ?? "") ? Smartphone : Monitor;
            return (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-center gap-3">
                  <Icon aria-hidden className="text-muted-foreground size-5 shrink-0" />
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">{deviceName(session.userAgent)}</p>
                    <p className="text-muted-foreground">Since {formatDate(session.createdAt)}{session.ipAddress && `, address ${session.ipAddress}`}</p>
                  </div>
                </div>
                {session.current ? <Badge variant="success">This device</Badge> : <ActionButton label="Sign out" about={deviceName(session.userAgent)} run={() => callApi("DELETE", `/users/me/sessions/${session.id}`, doneSchema)} />}
              </li>
            );
          })}
        </ul>
      )}
    </Loaded>
  );
}
