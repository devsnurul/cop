"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthPage } from "@/components/auth-page";
import { SignInMethods } from "@/components/google-button";
import { lazyPart } from "@/components/lazy-part";

// Where Google is the only way in, the form and its checks are never needed.
const RegisterForm = lazyPart(() => import("./register-form"));

export default function Page() {
  const [sentTo, setSentTo] = useState<string>();
  if (sentTo) {
    return (
      <AuthPage title="Check your email">
        <p role="status">We sent a message to {sentTo}. Open the link in it within one hour to finish.</p>
      </AuthPage>
    );
  }
  return (
    <AuthPage title="Create an account" description="Then start an organization, or join one.">
      <SignInMethods>
        <RegisterForm onSent={setSentTo} />
      </SignInMethods>
      <p className="text-muted-foreground text-sm">
        Already have an account?{" "}
        <Link className="text-primary font-medium underline-offset-4 hover:underline" href="/login" prefetch={false}>
          Sign in
        </Link>
      </p>
    </AuthPage>
  );
}
