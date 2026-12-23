"use client";

import { doneSchema, emailSchema } from "@cop/contracts";
import { useState } from "react";
import { AuthPage } from "@/components/auth-page";
import { SimpleForm } from "@/components/simple-form";
import { callApi } from "@/lib/api";

export default function Page() {
  const [sent, setSent] = useState(false);
  return (
    <AuthPage title="Reset your password">
      {sent ? (
        <p role="status">If this email has an account, a link is on its way. It works for 30 minutes.</p>
      ) : (
        <SimpleForm
          schema={emailSchema}
          submitLabel="Send the link"
          fields={[{ name: "email", label: "Email", type: "email", autoComplete: "username" }]}
          onSubmit={async (values) => {
            await callApi("POST", "/auth/password/forgot", doneSchema, values);
            setSent(true);
          }}
        />
      )}
    </AuthPage>
  );
}
