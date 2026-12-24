"use client";

import { doneSchema, invitationAcceptedSchema, invitationViewSchema, type Me } from "@cop/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { formatDate, Loading, Retry } from "@/components/app-ui";
import { AuthPage } from "@/components/auth-page";
import { SignInMethods, useProviders } from "@/components/google-button";
import { tokenFromLink } from "@/components/link-action";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { callApi, codeOf, messageOf, openPage } from "@/lib/api";
import { keepInvitation, keepPage, keptInvitation } from "@/lib/keep";
import { useMe } from "@/lib/session";
import { LoginForm } from "../login/login-form";

const TITLE = "You are invited";

// The token is after "#", so it never reaches a server. It is kept in this tab while the person signs in, and taken out of the address.
let token: string | null | undefined;
const readToken = () => (token ??= tokenFromLink() || keptInvitation());
const watchLink = (changed: () => void) => {
  const onChange = () => {
    const next = tokenFromLink();
    if (!next) return;
    token = next;
    changed();
  };
  addEventListener("hashchange", onChange);
  return () => removeEventListener("hashchange", onChange);
};

export default function Page() {
  // Undefined only while the page is built ahead of time.
  const invitation = useSyncExternalStore(watchLink, readToken, () => undefined);
  const me = useMe();
  const code = codeOf(me.error);
  useEffect(() => {
    if (!invitation) return;
    keepInvitation(invitation);
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }, [invitation]);
  useEffect(() => {
    if (code === "UNAUTHENTICATED" || code === "MFA_REQUIRED") keepPage("/join");
    if (code === "MFA_REQUIRED") window.location.replace("/two-step");
  }, [code]);

  if (invitation === null) {
    return (
      <AuthPage title="Open your invitation link" description="This page works only with a link from an organization. Open the whole link you were sent, or ask for a new one.">
        <Button asChild variant="outline"><Link href="/organizations">Go to your organizations</Link></Button>
      </AuthPage>
    );
  }
  if (invitation === undefined || me.isPending || code === "MFA_REQUIRED") return <AuthPage title={TITLE}><Loading /></AuthPage>;
  if (code === "UNAUTHENTICATED") return <SignInFirst />;
  if (me.isError) return <AuthPage title={TITLE}><Problem>{messageOf(me.error)}</Problem><Retry query={me} /></AuthPage>;
  return <Accept key={invitation} token={invitation} me={me.data} />;
}

const Problem = ({ children }: { children: ReactNode }) => <Alert variant="destructive"><AlertDescription>{children}</AlertDescription></Alert>;

function SignInFirst() {
  const canEmail = useProviders().data?.email;
  return (
    <AuthPage title={TITLE} description="Sign in to see which organization invited you. Nothing happens until you accept.">
      <SignInMethods>
        <LoginForm />
        <p className="text-sm">New here? <Link className="text-primary font-medium underline-offset-4 hover:underline" href="/register">Create an account</Link>.</p>
      </SignInMethods>
      {canEmail && <p className="text-muted-foreground text-sm">After you confirm a new account by email, open the invitation link again.</p>}
    </AuthPage>
  );
}

const PROBLEMS: Record<string, { title: string; text: string }> = {
  INVALID_LINK: { title: "This link doesn't work any more", text: "It ended, was used up or was stopped. Ask the person who sent it for a new one." },
  ALREADY_MEMBER: { title: "You are already a member", text: "You belong to this organization, so there is nothing to accept." },
  MEMBERSHIP_CLOSED: { title: "This link can't bring you back", text: "Your membership here was suspended or ended before. Ask the organization to let you back in." },
  PLAN_LIMIT_REACHED: { title: "The organization is full", text: "It has as many members as its plan allows. Tell the person who invited you. The link still works once there is room." },
  ORGANIZATION_SUSPENDED: { title: "This organization is suspended", text: "Nobody can join it now. Ask the person who invited you." },
};

function Accept({ token: invitation, me }: { token: string; me: Me }) {
  const view = useQuery({ queryKey: ["invitation", invitation], queryFn: () => callApi("POST", "/invitations/view", invitationViewSchema, { token: invitation }), retry: false, refetchOnWindowFocus: false });
  const accept = useMutation({
    mutationFn: () => callApi("POST", "/invitations/accept", invitationAcceptedSchema, { token: invitation }),
    onSuccess: ({ organizationId }) => {
      keepInvitation(null);
      openPage(`/organizations/${organizationId}`);
    },
  });
  const signOut = useMutation({ mutationFn: () => callApi("POST", "/auth/logout", doneSchema), onSuccess: () => openPage("/join") });
  const error = accept.error ?? view.error;
  const problem = PROBLEMS[codeOf(error) ?? ""];
  if (problem) {
    return (
      <AuthPage title={problem.title} description={problem.text}>
        <Button className="h-10 w-full" onClick={() => { keepInvitation(null); openPage("/organizations"); }}>Go to your organizations</Button>
        <OtherAccount me={me} signOut={() => signOut.mutate()} />
      </AuthPage>
    );
  }
  if (view.isPending) return <AuthPage title={TITLE}><Loading /></AuthPage>;
  if (view.isError) return <AuthPage title={TITLE}><Problem>{messageOf(view.error)}</Problem><Retry query={view} /></AuthPage>;
  const { organizationName, roleName, expiresAt } = view.data;
  return (
    <AuthPage title={`Join ${organizationName}`} description="You were invited to this organization.">
      {accept.isError && <Problem>{messageOf(accept.error)}</Problem>}
      <dl className="divide-y rounded-xl border px-4 text-sm">
        {[["Your role", roleName ?? "None yet. The organization gives you one after you join."], ["You join as", me.email], ["The link ends", formatDate(expiresAt)]].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-6 py-3"><dt className="text-muted-foreground shrink-0">{label}</dt><dd className="min-w-0 text-right font-medium break-words">{value}</dd></div>
        ))}
      </dl>
      <p className="text-muted-foreground text-sm">The people there will see your name and email.</p>
      <Button className="h-10 w-full" disabled={accept.isPending || accept.isSuccess} onClick={() => accept.mutate()}>{accept.isPending || accept.isSuccess ? "Joining…" : "Accept and join"}</Button>
      <OtherAccount me={me} signOut={() => signOut.mutate()} />
    </AuthPage>
  );
}

const OtherAccount = ({ me, signOut }: { me: Me; signOut: () => void }) => (
  <p className="text-sm">You are signed in as {me.name}. <button type="button" className="text-primary font-medium underline-offset-4 hover:underline" onClick={signOut}>Use another account</button></p>
);
