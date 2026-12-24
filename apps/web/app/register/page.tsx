"use client";

import { doneSchema, registerSchema } from "@cop/contracts";
import Link from "next/link";
import { useState } from "react";
import { AuthPage } from "@/components/auth-page";
import { SignInMethods } from "@/components/google-button";
import { SimpleForm } from "@/components/simple-form";
import { callApi } from "@/lib/api";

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
        <SimpleForm
          schema={registerSchema}
          submitLabel="Create account"
          fields={[
            { name: "name", label: "Full name", autoComplete: "name" },
            { name: "email", label: "Email", type: "email", autoComplete: "username" },
            { name: "password", label: "Password", type: "password", autoComplete: "new-password", hint: "At least 12 characters. A few random words work well." },
          ]}
          onSubmit={async (values) => {
            await callApi("POST", "/auth/register", doneSchema, values);
            setSentTo(values.email);
          }}
        />
      </SignInMethods>
      <p className="text-muted-foreground text-sm">
        Already have an account?{" "}
        <Link className="text-primary font-medium underline-offset-4 hover:underline" href="/login">
          Sign in
        </Link>
      </p>
    </AuthPage>
  );
}
