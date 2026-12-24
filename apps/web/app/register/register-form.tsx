"use client";

import { doneSchema, registerSchema } from "@cop/contracts";
import { SimpleForm } from "@/components/simple-form";
import { callApi } from "@/lib/api";

export default function RegisterForm({ onSent }: { onSent: (email: string) => void }) {
  return (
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
        onSent(values.email);
      }}
    />
  );
}
