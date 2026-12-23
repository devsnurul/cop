"use client";

import { doneSchema } from "@cop/contracts";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { callApi, messageOf } from "@/lib/api";

/** The token is after "#" in the emailed link, so it never reaches a server log. */
export const tokenFromLink = () => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";

/** One button that uses the token from an emailed link. */
export function LinkAction({ path, label, success }: { path: string; label: string; success: string }) {
  const action = useMutation({ mutationFn: () => callApi("POST", path, doneSchema, { token: tokenFromLink() || "missing" }) });
  if (action.isSuccess) {
    return (
      <>
        <p role="status">{success}</p>
        <Button asChild className="w-full">
          <Link href="/login">Go to sign in</Link>
        </Button>
      </>
    );
  }
  return (
    <>
      {action.isError && (
        <Alert variant="destructive">
          <AlertDescription>{messageOf(action.error)}</AlertDescription>
        </Alert>
      )}
      <Button className="w-full" disabled={action.isPending} onClick={() => action.mutate()}>
        {action.isPending ? "Please wait…" : label}
      </Button>
    </>
  );
}
