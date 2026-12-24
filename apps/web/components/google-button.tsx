"use client";

import { providersSchema, redirectSchema } from "@cop/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { callApi, messageOf } from "@/lib/api";

export const useProviders = () => useQuery({ queryKey: ["providers"], queryFn: () => callApi("GET", "/auth/providers", providersSchema) });

/** Google, and what needs a password as children. Each is shown only when this site offers it. */
export function SignInMethods({ children }: { children: ReactNode }) {
  const providers = useProviders();
  if (providers.isPending) return <Skeleton role="status" aria-label="Loading" className="h-10 w-full" />;
  if (providers.isError) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{messageOf(providers.error)}</AlertDescription>
      </Alert>
    );
  }
  const { google, email } = providers.data;
  return (
    <>
      {google && !email && <p>Use your Google account. If you are new here, this creates your account.</p>}
      {google && <GoogleButton only={!email} />}
      {email && children}
      {!google && !email && <p>Sign-in is not set up yet.</p>}
    </>
  );
}

function GoogleButton({ only }: { only: boolean }) {
  const start = useMutation({
    mutationFn: () => callApi("POST", "/auth/google/start", redirectSchema),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  return (
    <>
      {start.isError && (
        <Alert variant="destructive">
          <AlertDescription>{messageOf(start.error)}</AlertDescription>
        </Alert>
      )}
      <Button variant={only ? "default" : "outline"} className="w-full" disabled={start.isPending} onClick={() => start.mutate()}>
        Continue with Google
      </Button>
    </>
  );
}
