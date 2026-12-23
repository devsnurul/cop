"use client";

import { doneSchema, resetPasswordSchema } from "@cop/contracts";
import Link from "next/link";
import { useState } from "react";
import { AuthPage } from "@/components/auth-page";
import { tokenFromLink } from "@/components/link-action";
import { SimpleForm } from "@/components/simple-form";
import { Button } from "@/components/ui/button";
import { callApi } from "@/lib/api";

export default function Page() {
  const [done, setDone] = useState(false);
  return (
    <AuthPage title="Choose a new password" description="Every device is signed out when you change it.">
      {done ? (
        <>
          <p role="status">Your password is changed.</p>
          <Button asChild className="w-full">
            <Link href="/login">Go to sign in</Link>
          </Button>
        </>
      ) : (
        <SimpleForm
          schema={resetPasswordSchema.pick({ password: true })}
          submitLabel="Change password"
          fields={[{ name: "password", label: "New password", type: "password", autoComplete: "new-password", hint: "At least 12 characters." }]}
          onSubmit={async ({ password }) => {
            await callApi("POST", "/auth/password/reset", doneSchema, { password, token: tokenFromLink() || "missing" });
            setDone(true);
          }}
        />
      )}
    </AuthPage>
  );
}
