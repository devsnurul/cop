"use client";

import { doneSchema, loginSchema, totpCodeSchema, type Me } from "@cop/contracts";
import Link from "next/link";
import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { SimpleForm } from "@/components/simple-form";
import { Button } from "@/components/ui/button";
import { ApiFailure, callApi, codeOf } from "@/lib/api";

type Run = <T>(action: () => Promise<T>) => Promise<T>;
const StepUpContext = createContext<Run>((action) => action());
/** Runs an action. If the API wants a recent check, asks for it, then runs the action again. */
export const useStepUp = () => use(StepUpContext);

export function StepUp({ method, children }: { method: "code" | "password" | "sign-in"; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [waiting, setWaiting] = useState<{ resolve: () => void; reject: (error: Error) => void }>();

  useEffect(() => {
    if (waiting) dialog.current?.showModal();
    else dialog.current?.close();
  }, [waiting]);

  const run: Run = async (action) => {
    try {
      return await action();
    } catch (error) {
      if (codeOf(error) !== "STEP_UP_REQUIRED") throw error;
      await new Promise<void>((resolve, reject) => setWaiting({ resolve, reject }));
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
      {children}
      <dialog
        ref={dialog}
        onCancel={cancel}
        aria-labelledby="step-up-title"
        className="bg-card text-card-foreground m-auto w-full max-w-sm space-y-4 rounded-xl border p-6 shadow-lg backdrop:bg-black/50"
      >
        <h2 id="step-up-title" className="font-semibold">
          Confirm it is you
        </h2>
        {waiting && method === "code" && (
          <SimpleForm
            schema={totpCodeSchema}
            submitLabel="Confirm"
            fields={[{ name: "code", label: "Code from your app", autoComplete: "one-time-code", numeric: true }]}
            onSubmit={(values) => callApi("POST", "/auth/mfa/verify", doneSchema, values).then(confirmed)}
          />
        )}
        {waiting && method === "password" && (
          <SimpleForm
            schema={loginSchema.pick({ password: true })}
            submitLabel="Confirm"
            fields={[{ name: "password", label: "Password", type: "password", autoComplete: "current-password" }]}
            onSubmit={(values) => callApi("POST", "/auth/password/confirm", doneSchema, values).then(confirmed)}
          />
        )}
        {method === "sign-in" && (
          <p>
            <Link className="underline underline-offset-4" href="/login">
              Sign in again
            </Link>{" "}
            to continue.
          </p>
        )}
        <Button variant="outline" className="w-full" onClick={cancel}>
          Cancel
        </Button>
      </dialog>
    </StepUpContext>
  );
}

export const stepUpMethod = (me: Me) =>
  me.mfaEnabled ? ("code" as const) : me.signInMethods.includes("password") ? ("password" as const) : ("sign-in" as const);
