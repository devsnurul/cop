"use client";

import { doneSchema, loginSchema, redirectSchema, totpCodeSchema, type Me } from "@cop/contracts";
import { useMutation } from "@tanstack/react-query";
import { CircleAlert, CircleCheck } from "lucide-react";
import Link from "next/link";
import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { GoogleMark, useProviders } from "@/components/google-button";
import { SimpleForm } from "@/components/simple-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiFailure, callApi, codeOf, messageOf } from "@/lib/api";
import { currentPage, getSubmitting, keepWhileConfirming, returned, type Draft } from "@/lib/keep";

type Run = <T>(action: () => Promise<T>) => Promise<T>;
const StepUpContext = createContext<Run>((action) => action());
/** Runs an action. If the API wants a recent check, asks for it, then runs the action again. */
export const useStepUp = () => use(StepUpContext);

/** People with 2FA always use their code. Everyone else uses a password or Google, whichever they sign in with. */
export function StepUp({ me, children }: { me: Me; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [waiting, setWaiting] = useState<{ resolve: () => void; reject: (error: Error) => void; draft: Draft | null }>();

  useEffect(() => {
    if (waiting) dialog.current?.showModal();
    else dialog.current?.close();
  }, [waiting]);

  const run: Run = async (action) => {
    // Read before the first wait: by the time the API answers, another form may be sending.
    const draft = getSubmitting();
    try {
      return await action();
    } catch (error) {
      if (codeOf(error) !== "STEP_UP_REQUIRED") throw error;
      await new Promise<void>((resolve, reject) => setWaiting({ resolve, reject, draft }));
      return action();
    }
  };
  const confirmed = () => {
    waiting?.resolve();
    setWaiting(undefined);
  };
  const cancel = () => {
    waiting?.reject(new ApiFailure("CANCELLED", "Nothing was changed."));
    setWaiting(undefined);
  };

  return (
    <StepUpContext value={run}>
      <GoogleAnswer />
      {children}
      <dialog
        ref={dialog}
        onCancel={cancel}
        aria-labelledby="step-up-title"
        className="bg-card text-card-foreground m-auto w-[calc(100vw-2rem)] max-w-sm space-y-5 rounded-xl border p-6 shadow-2xl shadow-black/20"
      >
        <div className="space-y-1">
          <h2 id="step-up-title" className="text-lg font-semibold">Confirm it is you</h2>
          <p className="text-muted-foreground text-sm">This protects changes that matter. You won&apos;t be asked again for five minutes.</p>
        </div>
        {waiting && (me.mfaEnabled ? (
          <SimpleForm
            schema={totpCodeSchema}
            submitLabel="Confirm"
            fields={[{ name: "code", label: "Code from your app", autoComplete: "one-time-code", numeric: true }]}
            onSubmit={(values) => callApi("POST", "/auth/mfa/verify", doneSchema, values).then(confirmed)}
          />
        ) : (
          <WithoutCode me={me} draft={waiting.draft} confirmed={confirmed} />
        ))}
        <Button variant="outline" className="w-full" onClick={cancel}>Cancel</Button>
      </dialog>
    </StepUpContext>
  );
}

function WithoutCode({ me, draft, confirmed }: { me: Me; draft: Draft | null; confirmed: () => void }) {
  const providers = useProviders().data;
  const google = useMutation({
    mutationFn: () => callApi("POST", "/auth/google/confirm", redirectSchema, { returnTo: currentPage() }),
    onSuccess: ({ url }) => {
      keepWhileConfirming(draft);
      window.location.assign(url);
    },
  });
  if (!providers) return <p role="status" className="text-sm">Please wait…</p>;
  const password = me.signInMethods.includes("password") && providers.email;
  const withGoogle = me.signInMethods.includes("google") && providers.google;
  return (
    <>
      {password && (
        <SimpleForm
          schema={loginSchema.pick({ password: true })}
          submitLabel="Confirm"
          fields={[{ name: "password", label: "Password", type: "password", autoComplete: "current-password" }]}
          onSubmit={(values) => callApi("POST", "/auth/password/confirm", doneSchema, values).then(confirmed)}
        />
      )}
      {withGoogle && (
        <div className="space-y-3">
          <p className="text-sm">Google opens, and you choose the account you sign in with. Then you come back here and do this step again. {draft && "What you typed is kept."}</p>
          {google.isError && <p role="alert" className="text-destructive text-sm">{messageOf(google.error)}</p>}
          <Button variant={password ? "outline" : "default"} className="w-full" disabled={google.isPending || google.isSuccess} onClick={() => google.mutate()}>
            <GoogleMark /> {google.isSuccess ? "Opening Google…" : "Continue with Google"}
          </Button>
        </div>
      )}
      {!password && !withGoogle && <p className="text-sm"><Link className="text-primary font-medium underline underline-offset-4" href="/login">Sign in again</Link> to continue.</p>}
    </>
  );
}

/** What happened at Google, for someone who just came back to this page. */
function GoogleAnswer() {
  const [answer] = useState(() => ({ confirming: returned(), error: new URLSearchParams(window.location.search).get("error") }));
  const { confirming, error } = answer;
  useEffect(() => {
    if (error) window.history.replaceState(null, "", currentPage());
  }, [error]);
  if (!confirming && !error) return null;
  const text = !error
    ? `Google confirmed it is you. ${confirming?.draft ? "What you typed is still here, so check it and send it again." : "Now do the step again."}`
    : error === "access_denied"
      ? "You closed Google before it finished, so nothing was changed."
      : confirming
        ? "Google could not confirm it is you. Try again, and choose the same Google account you sign in with."
        : error === "account_already_linked_to_different_user"
          ? "That Google account already belongs to another account here."
          : "Google could not be connected. Please try again.";
  return (
    <Alert variant={error ? "destructive" : "default"} role={error ? "alert" : "status"}>
      {error ? <CircleAlert aria-hidden /> : <CircleCheck aria-hidden className="text-success!" />}
      <AlertDescription className={error ? undefined : "text-foreground"}>{text}</AlertDescription>
    </Alert>
  );
}
