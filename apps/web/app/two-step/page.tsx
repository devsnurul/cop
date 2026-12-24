"use client";

import { doneSchema, recoveryCodeSchema, totpCodeSchema } from "@cop/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { AuthPage } from "@/components/auth-page";
import { SimpleForm } from "@/components/simple-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { callApi, messageOf, openPage } from "@/lib/api";
import { pageToOpen } from "@/lib/keep";

const finish = () => openPage(pageToOpen());

export default function Page() {
  const [useRecovery, setUseRecovery] = useState(false);
  const lost = useMutation({ mutationFn: () => callApi("POST", "/auth/mfa/lost", doneSchema) });
  const signOut = useMutation({
    mutationFn: () => callApi("POST", "/auth/logout", doneSchema),
    onSuccess: () => openPage("/login"),
  });

  return (
    <AuthPage title="Two-step check" description={useRecovery ? "Enter one of your saved recovery codes." : "Enter the code from your authenticator app."}>
      {useRecovery ? (
        <SimpleForm
          key="recovery"
          schema={recoveryCodeSchema}
          submitLabel="Continue"
          fields={[{ name: "code", label: "Recovery code", autoComplete: "off" }]}
          onSubmit={(values) => callApi("POST", "/auth/mfa/recover", doneSchema, values).then(finish)}
        />
      ) : (
        <SimpleForm
          key="totp"
          schema={totpCodeSchema}
          submitLabel="Continue"
          fields={[{ name: "code", label: "6-digit code", autoComplete: "one-time-code", numeric: true }]}
          onSubmit={(values) => callApi("POST", "/auth/mfa/verify", doneSchema, values).then(finish)}
        />
      )}
      <div className="flex justify-between">
        <Button variant="link" className="px-0" onClick={() => setUseRecovery(!useRecovery)}>
          {useRecovery ? "Use my app instead" : "Use a recovery code"}
        </Button>
        <Button variant="link" className="px-0" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
          Sign out
        </Button>
      </div>
      {useRecovery && !lost.isSuccess && (
        <div className="space-y-2 border-t pt-4 text-sm">
          <p>Lost your phone and all your codes? Support can reset 2FA after checking your identity. It takes at least 72 hours.</p>
          <Button variant="outline" size="sm" disabled={lost.isPending} onClick={() => lost.mutate()}>
            Ask for a reset
          </Button>
        </div>
      )}
      {lost.isSuccess && <p role="status">Your request is open. Support will contact you.</p>}
      {(lost.isError || signOut.isError) && (
        <Alert variant="destructive">
          <AlertDescription>{messageOf(lost.error ?? signOut.error)}</AlertDescription>
        </Alert>
      )}
    </AuthPage>
  );
}
