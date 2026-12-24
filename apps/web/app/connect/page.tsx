"use client";

import { apiScopeSchema, connectViewSchema, doneSchema, redirectSchema, type ApiScope, type Me } from "@cop/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { z } from "zod";
import { SCOPES } from "@/components/api-access";
import { Failure, Loading, Retry } from "@/components/app-ui";
import { AuthPage } from "@/components/auth-page";
import { SignInMethods } from "@/components/google-button";
import { SimpleForm } from "@/components/simple-form";
import { StepUp, useStepUp } from "@/components/step-up";
import { Button } from "@/components/ui/button";
import { ApiFailure, callApi, codeOf } from "@/lib/api";
import { currentPage, forgetPage, keepPage } from "@/lib/keep";
import { useMe } from "@/lib/session";
import { LoginForm } from "../login/login-form";

const TITLE = "Connect an app";
/** The API sends people here with this when the app's request was wrong. Read only in the browser, because the page is built ahead of time. */
const isRefused = () => /^[a-z_]+$/.test(new URLSearchParams(window.location.search).get("request_error") ?? "");

/** AI apps send people here to ask for access. The request is in the address, signed by the API, and only the API reads it. */
export default function Page() {
  const me = useMe();
  const code = codeOf(me.error);
  useEffect(() => {
    if (isRefused()) return;
    if (code === "UNAUTHENTICATED" || code === "MFA_REQUIRED") keepPage(currentPage());
    if (code === "MFA_REQUIRED") window.location.replace("/two-step");
  }, [code]);
  const signedIn = me.isSuccess;
  useEffect(() => {
    if (signedIn) forgetPage();
  }, [signedIn]);

  if (me.isPending) return <AuthPage title={TITLE}><Loading /></AuthPage>;
  if (isRefused()) return <Stopped title="This app's request was not valid">Nothing was connected. Go back to the app and start again.</Stopped>;
  if (code === "MFA_REQUIRED") return <AuthPage title={TITLE}><Loading /></AuthPage>;
  if (code === "UNAUTHENTICATED") {
    return (
      <AuthPage title={TITLE} description="An app asks to read your organization's records. Sign in to see which one. Nothing happens until you allow it.">
        <SignInMethods><LoginForm /></SignInMethods>
      </AuthPage>
    );
  }
  if (me.isError) return <AuthPage title={TITLE}><Failure error={me.error} /><Retry query={me} /></AuthPage>;
  return <Request me={me.data} />;
}

function Request({ me }: { me: Me }) {
  // Without what Google adds to the address after a check that failed.
  const [query] = useState(() => currentPage().split("?")[1] ?? "");
  const view = useQuery({ queryKey: ["connect", query], queryFn: () => callApi("POST", "/auth/connect/view", connectViewSchema, { query }), enabled: query !== "", retry: false, refetchOnWindowFocus: false, staleTime: Infinity });
  const [expired, setExpired] = useState(false);
  const signOut = useMutation({ mutationFn: () => callApi("POST", "/auth/logout", doneSchema), onSuccess: () => window.location.reload() });

  if (query === "") return <Stopped title="Start from your AI app">This page opens by itself when you add Joint Venture to an app such as Claude or ChatGPT. The address to add is in your organization&apos;s settings.</Stopped>;
  if (expired || codeOf(view.error) === "INVALID_LINK") return <Stopped title="This request has expired">Nothing was connected. Go back to the app and start again.</Stopped>;
  if (view.isPending) return <AuthPage title={TITLE}><Loading /></AuthPage>;
  if (view.isError) return <AuthPage title={TITLE}><Failure error={view.error} /><Retry query={view} /></AuthPage>;
  return (
    <AuthPage title="An app wants access" description="Allow it only if you just started this yourself.">
      <StepUp me={me}><Decide query={query} request={view.data} onExpired={() => setExpired(true)} /></StepUp>
      <div className="space-y-2">
        <p className="text-sm">You are signed in as {me.email}. <button type="button" disabled={signOut.isPending} className="text-primary font-medium underline-offset-4 hover:underline" onClick={() => signOut.mutate()}>Use another account</button></p>
        <Failure error={signOut.error} />
      </div>
    </AuthPage>
  );
}

const Stopped = ({ title, children }: { title: string; children: ReactNode }) => (
  <AuthPage title={title}>
    <p>{children}</p>
    <Button asChild variant="outline"><Link href="/organizations" prefetch={false}>Go to your organizations</Link></Button>
  </AuthPage>
);

const form = z.object({ organizationId: z.string().min(1, "Choose an organization."), scope: apiScopeSchema });
const ON_THIS_DEVICE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function Decide({ query, request, onExpired }: { query: string; request: z.output<typeof connectViewSchema>; onExpired: () => void }) {
  const { appName, redirectHost, scopes, organizations } = request;
  const stepUp = useStepUp();
  const queries = useQueryClient();
  const [needsMfa, setNeedsMfa] = useState(false);
  const [leaving, setLeaving] = useState<"allowed" | "refused">();

  const send = async (decision: { accept: false } | { accept: true; organizationId: string; scope: ApiScope }) => {
    setNeedsMfa(false);
    try {
      const { url } = await stepUp(() => callApi("POST", "/auth/connect/decide", redirectSchema, { ...decision, query }));
      setLeaving(decision.accept ? "allowed" : "refused");
      // The API made this address from the app's registration. Nothing in it is taken from this page.
      window.location.assign(url);
    } catch (error) {
      const code = codeOf(error);
      if (code === "INVALID_LINK") onExpired();
      if (code === "MFA_SETUP_REQUIRED") setNeedsMfa(true);
      // Signed out in the meantime: the page then asks to sign in again.
      if (code === "UNAUTHENTICATED" || code === "MFA_REQUIRED") void queries.invalidateQueries({ queryKey: ["me"] });
      if (code === "SCOPE_NOT_ASKED") throw new ApiFailure(code, "", { scope: ["The app did not ask for this. Choose the other one."] });
      throw error;
    }
  };
  const refuse = useMutation({ mutationFn: () => send({ accept: false }) });

  if (leaving) {
    return (
      <div role="status" className="space-y-2">
        <p className="font-medium">{leaving === "allowed" ? "Connected." : "Refused. The app got no access."} Going back to {redirectHost}…</p>
        <p className="text-muted-foreground text-sm">If nothing happens, open the app yourself. You can close this page.{leaving === "allowed" && " To disconnect it later, open your organization's settings."}</p>
      </div>
    );
  }
  return (
    <>
      <dl className="space-y-4 rounded-xl border p-4">
        <div>
          <dt className="text-muted-foreground text-sm">You will be sent to</dt>
          <dd className="text-2xl leading-tight font-semibold tracking-tight break-all">{redirectHost}</dd>
          <dd className="text-muted-foreground pt-1 text-sm">{ON_THIS_DEVICE.test(redirectHost) ? "This is a program on your own device, such as Claude Code." : "Refuse if you don't know this address."}</dd>
        </div>
        <div className="border-t pt-4 text-sm">
          <dt className="text-muted-foreground">The app calls itself</dt>
          <dd className="break-words"><bdi>&ldquo;{appName}&rdquo;</bdi>. It chose this name, and nobody checked it.</dd>
        </div>
      </dl>
      {organizations.length === 0 ? (
        <p className="text-sm">You are not in an active organization, so there is nothing to connect.</p>
      ) : scopes.length === 0 ? (
        <p className="text-sm">The app did not ask for anything it can have here, so it can&apos;t be connected.</p>
      ) : (
        <SimpleForm
          schema={form}
          submitLabel="Allow"
          fields={[
            {
              name: "organizationId", label: "Organization", hint: "The app sees this one only, and there only what you may see.",
              options: [...(organizations.length > 1 ? [{ value: "", label: "Choose one" }] : []), ...organizations.map((o) => ({ value: o.id, label: o.name }))],
            },
            { name: "scope", label: "What it may do", options: scopes.map((s) => ({ value: s, label: SCOPES[s].label })), hint: scopes.map((s) => `${SCOPES[s].label}: ${SCOPES[s].about}`).join(" ") },
          ]}
          onSubmit={(values) => send({ accept: true, ...values })}
        />
      )}
      {needsMfa && <p className="text-sm"><a href="/security" target="_blank" rel="noopener" className="text-primary font-medium underline underline-offset-4">Set up 2FA in a new tab</a>, then come back and press Allow again. Or choose another organization.</p>}
      <Button variant="outline" className="h-10 w-full" disabled={refuse.isPending} onClick={() => refuse.mutate()}>{refuse.isPending ? "Please wait…" : "Refuse"}</Button>
      <Failure error={refuse.error} />
      <div className="space-y-2 border-t pt-5 text-sm">
        <p className="flex gap-2 font-medium"><Ban aria-hidden className="mt-0.5 size-4 shrink-0" /> It can never approve anything, move money, or change people or roles.</p>
        <p className="text-muted-foreground">What it reads is sent to the company that runs the app.</p>
      </div>
    </>
  );
}
