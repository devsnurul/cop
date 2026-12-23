"use client";

import { changePasswordSchema, doneSchema, emailSchema, meSchema, providersSchema, redirectSchema, sessionListSchema, type Me } from "@cop/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { SimpleForm } from "@/components/simple-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { callApi, codeOf, messageOf, openPage } from "@/lib/api";
import { StepUp, stepUpMethod, useStepUp } from "./step-up";
import { TwoFactor } from "./two-factor";

const REDIRECTS: Record<string, string> = { UNAUTHENTICATED: "/login", MFA_REQUIRED: "/two-step" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

const Failure = ({ error }: { error: unknown }) =>
  error ? (
    <Alert variant="destructive">
      <AlertDescription>{messageOf(error)}</AlertDescription>
    </Alert>
  ) : null;

export default function Page() {
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => callApi("GET", "/users/me", meSchema),
    retry: (count, error) => codeOf(error) === "UNREACHABLE" && count < 2,
  });
  const code = codeOf(me.error);
  const redirect = code ? REDIRECTS[code] : undefined;
  useEffect(() => {
    if (redirect) window.location.replace(redirect);
  }, [redirect]);

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-6 py-12">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Account security</h1>
          {me.data && <p className="text-muted-foreground">{me.data.email}</p>}
        </div>
        <SignOut />
      </header>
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
        <StepUp method={stepUpMethod(me.data)}>
          <Settings me={me.data} />
        </StepUp>
      )}
    </main>
  );
}

function SignOut() {
  const signOut = useMutation({
    mutationFn: () => callApi("POST", "/auth/logout", doneSchema),
    onSuccess: () => openPage("/login"),
  });
  return (
    <Button variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
      {signOut.isError ? "Try to sign out again" : "Sign out"}
    </Button>
  );
}

function Settings({ me }: { me: Me }) {
  return (
    <>
      <Section title="Two-factor authentication">
        <TwoFactor enabled={me.mfaEnabled} codesLeft={me.recoveryCodesLeft} />
      </Section>
      <Section title="Sign-in methods">
        <Google linked={me.signInMethods.includes("google")} canRemove={me.signInMethods.length > 1} />
        {me.signInMethods.includes("password") ? <ChangePassword /> : <p>To add a password, sign out and use &quot;Forgot password&quot;.</p>}
      </Section>
      <Section title="Email">
        <ChangeEmail me={me} />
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
  const providers = useQuery({ queryKey: ["providers"], queryFn: () => callApi("GET", "/auth/providers", providersSchema) });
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
