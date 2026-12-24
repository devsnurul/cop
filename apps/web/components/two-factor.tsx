"use client";

import { doneSchema, enrollmentSchema, recoveryCodesSchema, totpCodeSchema } from "@cop/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { SimpleForm } from "@/components/simple-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { callApi, messageOf } from "@/lib/api";
import { useStepUp } from "@/components/step-up";

export function TwoFactor({ enabled, codesLeft }: { enabled: boolean; codesLeft: number }) {
  const stepUp = useStepUp();
  const queries = useQueryClient();
  const [codes, setCodes] = useState<string[]>();
  const [askDisable, setAskDisable] = useState(false);
  const refresh = () => queries.invalidateQueries();

  const enroll = useMutation({ mutationFn: () => stepUp(() => callApi("POST", "/auth/mfa/enroll", enrollmentSchema)) });
  const replace = useMutation({
    mutationFn: () => stepUp(() => callApi("POST", "/auth/mfa/recovery-codes", recoveryCodesSchema)),
    onSuccess: (data) => {
      setCodes(data.recoveryCodes);
      return refresh();
    },
  });
  const disable = useMutation({
    mutationFn: () => stepUp(() => callApi("POST", "/auth/mfa/disable", doneSchema)),
    onSuccess: () => {
      setAskDisable(false);
      enroll.reset();
      return refresh();
    },
  });
  const error = enroll.error ?? replace.error ?? disable.error;

  if (codes) {
    return (
      <div className="space-y-4">
        <p>Save these recovery codes somewhere safe. Each works once, and you won&apos;t see them again.</p>
        <ul className="bg-background columns-2 rounded-lg border p-4 font-mono text-sm break-all">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          <CopyButton text={codes.join("\n")} label="Copy" />
          <Button onClick={() => setCodes(undefined)}>I saved them</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{messageOf(error)}</AlertDescription>
        </Alert>
      )}
      {enabled ? (
        <>
          <p className="text-sm">You have {codesLeft} unused recovery codes. {codesLeft < 3 && "Get new ones before they run out."}</p>
          {askDisable ? (
            <div className="space-y-3">
              <p className="text-sm">Turn off 2FA? Then a stolen password or Google account is enough to get in. If an organization asks every member to use 2FA, you can&apos;t open it until you turn it on again.</p>
              <div className="flex gap-3">
                <Button variant="destructive" disabled={disable.isPending} onClick={() => disable.mutate()}>
                  Turn off 2FA
                </Button>
                <Button variant="outline" onClick={() => setAskDisable(false)}>
                  Keep it on
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" disabled={replace.isPending} onClick={() => replace.mutate()}>
                Get new recovery codes
              </Button>
              <Button variant="outline" onClick={() => setAskDisable(true)}>
                Turn off 2FA
              </Button>
            </div>
          )}
        </>
      ) : enroll.data ? (
        <>
          <p>Scan this with Google Authenticator, Microsoft Authenticator, Authy or a similar app.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- a generated image, nothing to optimize */}
          <img
            className="size-48 rounded-md bg-white p-2"
            alt="QR code for your authenticator app"
            src={`data:image/svg+xml,${encodeURIComponent(enroll.data.qrSvg)}`}
          />
          <p className="text-sm">
            Can&apos;t scan it? Enter this key: <code className="font-mono break-all">{enroll.data.secret}</code>
          </p>
          <SimpleForm
            schema={totpCodeSchema}
            submitLabel="Turn on 2FA"
            fields={[{ name: "code", label: "6-digit code from the app", autoComplete: "one-time-code", numeric: true }]}
            onSubmit={async (values) => {
              const data = await stepUp(() => callApi("POST", "/auth/mfa/confirm", recoveryCodesSchema, values));
              setCodes(data.recoveryCodes);
              await refresh();
            }}
          />
        </>
      ) : (
        <>
          <p className="text-sm">A code from your phone, after your password or Google. It is your choice. We recommend it if you approve payments or manage people, because a stolen password or Google account is then not enough to get in.</p>
          <Button variant="outline" disabled={enroll.isPending} onClick={() => enroll.mutate()}>
            Set up 2FA
          </Button>
        </>
      )}
    </div>
  );
}
