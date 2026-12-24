"use client";

import { doneSchema, mobileAuthorizeSchema, redirectSchema, type Me } from "@cop/contracts";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Failure, Loading, Retry } from "@/components/app-ui";
import { AuthPage } from "@/components/auth-page";
import { SignInMethods } from "@/components/google-button";
import { StepUp, useStepUp } from "@/components/step-up";
import { Button } from "@/components/ui/button";
import { callApi, codeOf } from "@/lib/api";
import { currentPage, forgetPage, keepPage } from "@/lib/keep";
import { useMe } from "@/lib/session";
import { LoginForm } from "../login/lazy-form";

const TITLE = "Sign in to the app";
type Asked = ReturnType<typeof readRequest>;

/** The mobile app opens this page with its request in the address. The API decides which app addresses are allowed. */
function readRequest() {
  const query = new URLSearchParams(window.location.search);
  const { recent, ...rest } = Object.fromEntries(query);
  return mobileAuthorizeSchema.safeParse({ ...rest, recent: recent === "1" }).data;
}

export default function Page() {
  const me = useMe();
  const code = codeOf(me.error);
  useEffect(() => {
    if (code === "UNAUTHENTICATED" || code === "MFA_REQUIRED") keepPage(currentPage());
    if (code === "MFA_REQUIRED") window.location.replace("/two-step");
  }, [code]);
  const signedIn = me.isSuccess;
  useEffect(() => {
    if (signedIn) forgetPage();
  }, [signedIn]);

  if (me.isPending || code === "MFA_REQUIRED") return <AuthPage title={TITLE}><Loading /></AuthPage>;
  if (code === "UNAUTHENTICATED") {
    return <AuthPage title={TITLE} description="Sign in here first. Then you go back to the Joint Venture app."><SignInMethods><LoginForm /></SignInMethods></AuthPage>;
  }
  if (me.isError) return <AuthPage title={TITLE}><Failure error={me.error} /><Retry query={me} /></AuthPage>;
  return <Request me={me.data} />;
}

function Request({ me }: { me: Me }) {
  const [asked] = useState(readRequest);
  const signOut = useMutation({ mutationFn: () => callApi("POST", "/auth/logout", doneSchema), onSuccess: () => window.location.reload() });
  if (!asked) return <AuthPage title="Start from the app"><p>This page opens by itself when you sign in from the Joint Venture app on your phone.</p></AuthPage>;
  return (
    <AuthPage title={TITLE} description="Continue only if you just pressed the button in the Joint Venture app yourself.">
      <StepUp me={me}><Continue me={me} asked={asked} /></StepUp>
      <div className="space-y-2">
        <Button variant="outline" className="h-10 w-full" disabled={signOut.isPending} onClick={() => signOut.mutate()}>Use another account</Button>
        <Failure error={signOut.error} />
      </div>
    </AuthPage>
  );
}

function Continue({ me, asked }: { me: Me; asked: NonNullable<Asked> }) {
  const stepUp = useStepUp();
  // A press, never by itself: otherwise any app on the phone could ask for a sign-in without the person noticing.
  const open = useMutation({
    mutationFn: () => stepUp(() => callApi("POST", "/auth/mobile/authorize", redirectSchema, asked)),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  return (
    <div className="space-y-4">
      <p>You are signed in as <strong className="font-medium break-all">{me.email}</strong>.</p>
      {open.data ? (
        <div role="status" className="space-y-3">
          <p>Going back to the app…</p>
          <Button asChild className="h-10 w-full"><a href={open.data.url}>Open the app</a></Button>
          <p className="text-muted-foreground text-sm">This works for two minutes. After that, start again from the app.</p>
        </div>
      ) : (
        <Button className="h-10 w-full" disabled={open.isPending} onClick={() => open.mutate()}>{open.isPending ? "Please wait…" : "Continue to the app"}</Button>
      )}
      <Failure error={open.error} />
    </div>
  );
}
