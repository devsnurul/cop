"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuthPage } from "@/components/auth-page";
import { SignInMethods, useProviders } from "@/components/google-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { LoginForm } from "./lazy-form";

export default function Page() {
  return (
    <AuthPage title="Sign in" description="Welcome back.">
      {/* The address is known only in the browser, because this page is built ahead of time. */}
      <Suspense>
        <GoogleError />
      </Suspense>
      <SignInMethods>
        <LoginForm />
        <div className="flex justify-between text-sm">
          <Link className="text-primary font-medium underline-offset-4 hover:underline" href="/forgot-password" prefetch={false}>
            Forgot password?
          </Link>
          <Link className="text-primary font-medium underline-offset-4 hover:underline" href="/register" prefetch={false}>
            Create an account
          </Link>
        </div>
      </SignInMethods>
    </AuthPage>
  );
}

const ERRORS: Record<string, string> = {
  ACCOUNT_DEACTIVATED: "This account is deactivated, so it can't sign in. Its records are kept. If you think this is a mistake, contact the people who run this site.",
  access_denied: "You closed Google before it finished. You can try again.",
  account_not_linked: "This email already has an account that uses another way to sign in. Ask the people who run this site for help.",
};

function GoogleError() {
  const error = useSearchParams().get("error");
  const passwords = useProviders().data?.email;
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {error === "account_not_linked" && passwords ? "This email already has an account. Sign in with your password, then connect Google under My account." : (ERRORS[error] ?? "Google sign-in did not finish. Please try again.")}
      </AlertDescription>
    </Alert>
  );
}
