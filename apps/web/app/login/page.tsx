"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AuthPage } from "@/components/auth-page";
import { SignInMethods, useProviders } from "@/components/google-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { LoginForm } from "./login-form";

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
          <Link className="text-primary font-medium underline-offset-4 hover:underline" href="/forgot-password">
            Forgot password?
          </Link>
          <Link className="text-primary font-medium underline-offset-4 hover:underline" href="/register">
            Create an account
          </Link>
        </div>
      </SignInMethods>
    </AuthPage>
  );
}

function GoogleError() {
  const error = useSearchParams().get("error");
  const passwords = useProviders().data?.email;
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {error !== "account_not_linked"
          ? "Google sign-in did not finish. Please try again."
          : passwords
            ? "This email already has an account. Sign in with your password, then add Google in your security settings."
            : "This email already has an account that uses another way to sign in. Ask the person who runs this site for help."}
      </AlertDescription>
    </Alert>
  );
}
