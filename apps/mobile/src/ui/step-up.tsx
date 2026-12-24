import { totpCodeSchema } from "@cop/contracts";
import { useEffect, useState } from "react";
import { ApiFailure, type Check } from "../lib/api";
import { Button, Failure, Field, Loading, Sheet, Txt, useAction } from "./kit";

export type StepUpRequest = { check: Check; resolve: () => void; reject: (error: Error) => void };
type Props = { request: StepUpRequest; usesCode: () => Promise<boolean>; sendCode: (code: string) => Promise<unknown>; signInAgain: () => Promise<void>; close: () => void };

/** People with 2FA enter their code. Everyone else signs in again in the browser. Then the action goes on by itself. */
export function StepUpSheet({ request, usesCode, sendCode, signInAgain, close }: Props) {
  const [withCode, setWithCode] = useState<boolean | null>(null);
  const [code, setCode] = useState("");
  const find = useAction(async () => setWithCode(await usesCode()));
  const { start } = find;
  useEffect(() => {
    start();
    // Only once, when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const done = () => {
    close();
    request.resolve();
  };
  const cancel = () => {
    close();
    request.reject(new ApiFailure("NOT_CONFIRMED", "You did not confirm it is you, so nothing was changed."));
  };
  const confirm = useAction(async (text: string) => {
    const checked = totpCodeSchema.safeParse({ code: text });
    if (!checked.success) throw new ApiFailure("CODE", "Enter the 6 digits.");
    try {
      await sendCode(checked.data.code);
    } catch (error) {
      setCode("");
      throw error;
    }
    done();
  });
  const again = useAction(async () => {
    await signInAgain();
    done();
  });
  return (
    <Sheet title="Confirm it is you" about={request.check === "MFA_REQUIRED" ? "Your account uses 2FA. Enter a code to continue." : "This protects changes that matter. You won't be asked again for five minutes."} onClose={cancel}>
      {withCode === null ? (
        find.error ? <><Failure error={find.error} /><Button label="Try again" onPress={find.start} /></> : <Loading rows={1} />
      ) : withCode ? (
        <>
          <Field
            label="Code from your authenticator app" value={code} keyboardType="number-pad" inputMode="numeric" autoComplete="one-time-code" textContentType="oneTimeCode" autoFocus maxLength={6}
            onChangeText={(text) => {
              const digits = text.replace(/\D/g, "");
              setCode(digits);
              if (digits.length === 6) confirm.start(digits);
            }}
          />
          <Failure error={confirm.error} />
          <Button label="Confirm" busy={confirm.busy} onPress={() => confirm.start(code)} />
        </>
      ) : (
        <>
          <Txt>Your browser opens, and you sign in with the same account. Then you come back here, and what you were doing goes on.</Txt>
          <Failure error={again.error} />
          <Button label="Continue in the browser" busy={again.busy} onPress={again.start} />
        </>
      )}
      <Button label="Cancel" kind="quiet" onPress={cancel} />
    </Sheet>
  );
}
