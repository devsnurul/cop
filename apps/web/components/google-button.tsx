"use client";

import { providersSchema, redirectSchema } from "@cop/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { askEarly, callApi, messageOf } from "@/lib/api";
import { pageToOpen } from "@/lib/keep";

export const useProviders = () => useQuery({ queryKey: ["providers"], queryFn: () => callApi("GET", "/auth/providers", providersSchema) });

/** Google, and what needs a password as children. Each is shown only when this site offers it. */
export function SignInMethods({ children }: { children: ReactNode }) {
  askEarly("/auth/providers");
  const providers = useProviders();
  if (providers.isPending) {
    return (
      <>
        <Skeleton role="status" aria-label="Loading" className="h-10 w-full" />
        <noscript>This page needs JavaScript. Turn it on in your browser, then load the page again.</noscript>
      </>
    );
  }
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
      {google && !email && <p className="text-muted-foreground">Use your Google account. If you are new here, this creates your account.</p>}
      {google && <GoogleButton only={!email} />}
      {google && email && <p className="text-muted-foreground before:bg-border after:bg-border flex items-center gap-3 text-sm before:h-px before:flex-1 after:h-px after:flex-1">or with email</p>}
      {email && children}
      {!google && !email && <p>Sign-in is not set up yet.</p>}
    </>
  );
}

/** One colour, so it fits both themes and both buttons. */
export const GoogleMark = () => (
  <svg viewBox="0 0 24 24" aria-hidden fill="currentColor">
    <path d="M12 10.2v3.9h5.5c-.24 1.26-.97 2.33-2.06 3.05v2.53h3.33C20.72 17.9 22 15.3 22 12.23c0-.7-.06-1.38-.18-2.03H12Z" />
    <path d="M12 22c2.7 0 4.96-.9 6.6-2.42l-3.2-2.5c-.9.6-2.03.95-3.4.95-2.6 0-4.8-1.76-5.6-4.12H3.1v2.6A9.99 9.99 0 0 0 12 22Z" />
    <path d="M6.4 13.9a6 6 0 0 1 0-3.82v-2.6H3.1a10 10 0 0 0 0 9.02l3.3-2.6Z" />
    <path d="M12 5.97c1.47 0 2.78.5 3.82 1.5l2.85-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.9 5.48l3.3 2.6C7.2 7.72 9.4 5.97 12 5.97Z" />
  </svg>
);

function GoogleButton({ only }: { only: boolean }) {
  const start = useMutation({
    mutationFn: () => callApi("POST", "/auth/google/start", redirectSchema, { returnTo: pageToOpen() }),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  return (
    <>
      {start.isError && (
        <Alert variant="destructive">
          <AlertDescription>{messageOf(start.error)}</AlertDescription>
        </Alert>
      )}
      <Button variant={only ? "default" : "outline"} className="h-10 w-full" disabled={start.isPending} onClick={() => start.mutate()}>
        <GoogleMark />
        Continue with Google
      </Button>
    </>
  );
}
