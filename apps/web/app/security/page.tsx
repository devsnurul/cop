"use client";

import { changePasswordSchema, doneSchema, emailSchema, redirectSchema, sessionListSchema, type Me } from "@cop/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Failure, Section } from "@/components/app-ui";
import { useProviders } from "@/components/google-button";
import { SignedIn } from "@/components/signed-in";
import { SimpleForm } from "@/components/simple-form";
import { useStepUp } from "@/components/step-up";
import { TwoFactor } from "@/components/two-factor";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { callApi } from "@/lib/api";

export default function Page() {
  return <SignedIn title="My account" about="How you sign in, and where you are signed in.">{(me) => <Settings me={me} />}</SignedIn>;
}

function Settings({ me }: { me: Me }) {
  const canEmail = useProviders().data?.email;
  return (
    <>
      <Section title="Two-factor authentication">
        <TwoFactor enabled={me.mfaEnabled} codesLeft={me.recoveryCodesLeft} />
      </Section>
      <Section title="Sign-in methods">
        <Google linked={me.signInMethods.includes("google")} canRemove={me.signInMethods.length > 1} />
        {canEmail && (me.signInMethods.includes("password") ? <ChangePassword /> : <p>To add a password, sign out and use &quot;Forgot password&quot;.</p>)}
      </Section>
      <Section title="Email">
        {canEmail ? <ChangeEmail me={me} /> : <p>Your email is {me.email}. It comes from your Google account and can&apos;t be changed here.</p>}
      </Section>
      <Section title="Where you are signed in">
        <Sessions />
      </Section>
    </>
  );
}

function ChangePassword() {
  const queries = useQueryClient();
  const [changes, setChanges] = useState(0);
  return (
    <>
      {changes > 0 && <p role="status">Your password is changed. Your other devices were signed out.</p>}
      <SimpleForm
        key={changes}
        schema={changePasswordSchema}
        submitLabel="Change password"
        fields={[
          { name: "currentPassword", label: "Current password", type: "password", autoComplete: "current-password" },
          { name: "newPassword", label: "New password", type: "password", autoComplete: "new-password", hint: "At least 12 characters." },
        ]}
        onSubmit={async (values) => {
          await callApi("POST", "/auth/password/change", doneSchema, values);
          setChanges(changes + 1);
          await queries.invalidateQueries({ queryKey: ["sessions"] });
        }}
      />
    </>
  );
}

function Google({ linked, canRemove }: { linked: boolean; canRemove: boolean }) {
  const stepUp = useStepUp();
  const queries = useQueryClient();
  const providers = useProviders();
  const link = useMutation({
    mutationFn: () => stepUp(() => callApi("POST", "/auth/google/link", redirectSchema)),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const unlink = useMutation({
    mutationFn: () => stepUp(() => callApi("POST", "/auth/google/unlink", doneSchema)),
    onSuccess: () => queries.invalidateQueries({ queryKey: ["me"] }),
  });
  if (!linked && !providers.data?.google) return null;
  return (
    <>
      <Failure error={link.error ?? unlink.error} />
      <div className="flex items-center justify-between gap-4 border-b pb-4">
        <span>{linked ? "Google is connected" : "Google is not connected"}</span>
        {linked ? (
          canRemove && (
            <Button variant="outline" size="sm" disabled={unlink.isPending} onClick={() => unlink.mutate()}>
              Remove
            </Button>
          )
        ) : (
          <Button variant="outline" size="sm" disabled={link.isPending} onClick={() => link.mutate()}>
            Connect
          </Button>
        )}
      </div>
    </>
  );
}

function ChangeEmail({ me }: { me: Me }) {
  const stepUp = useStepUp();
  const queries = useQueryClient();
  return (
    <>
      <p>Your email is {me.email}.</p>
      {me.pendingEmail && (
        <p role="status">
          It changes to {me.pendingEmail} 72 hours after you asked, once you open the link we sent there. A link to cancel is in your current inbox.
        </p>
      )}
      <SimpleForm
        key={me.pendingEmail}
        schema={emailSchema}
        submitLabel="Change email"
        fields={[{ name: "email", label: "New email", type: "email", autoComplete: "email" }]}
        onSubmit={async (values) => {
          await stepUp(() => callApi("POST", "/auth/email-change/request", doneSchema, values));
          await queries.invalidateQueries({ queryKey: ["me"] });
        }}
      />
    </>
  );
}

function Sessions() {
  const queries = useQueryClient();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => callApi("GET", "/users/me/sessions", sessionListSchema) });
  const end = useMutation({
    mutationFn: (id: string) => callApi("DELETE", `/users/me/sessions/${id}`, doneSchema),
    onSettled: () => queries.invalidateQueries({ queryKey: ["sessions"] }),
  });
  if (sessions.isPending) return <Skeleton className="h-16 w-full" />;
  return (
    <>
      <Failure error={sessions.error ?? end.error} />
      <ul className="divide-y">
        {sessions.data?.map((session) => (
          <li key={session.id} className="flex items-center justify-between gap-4 py-3">
            <div className="min-w-0 text-sm">
              <p className="truncate">{session.userAgent ?? "Unknown device"}</p>
              <p className="text-muted-foreground">
                {session.current ? "This device" : (session.ipAddress ?? "Unknown address")}, since {new Date(session.createdAt).toLocaleString()}
              </p>
            </div>
            {!session.current && (
              <Button variant="outline" size="sm" disabled={end.isPending} onClick={() => end.mutate(session.id)}>
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
