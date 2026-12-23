"use client";

import { providersSchema, redirectSchema } from "@cop/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { callApi, messageOf } from "@/lib/api";

/** Shown only when Google sign-in is set up for this environment. */
export function GoogleButton() {
  const providers = useQuery({ queryKey: ["providers"], queryFn: () => callApi("GET", "/auth/providers", providersSchema) });
  const start = useMutation({
    mutationFn: () => callApi("POST", "/auth/google/start", redirectSchema),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  if (!providers.data?.google) return null;
  return (
    <>
      {start.isError && (
        <Alert variant="destructive">
          <AlertDescription>{messageOf(start.error)}</AlertDescription>
        </Alert>
      )}
      <Button variant="outline" className="w-full" disabled={start.isPending} onClick={() => start.mutate()}>
        Continue with Google
      </Button>
    </>
  );
}
