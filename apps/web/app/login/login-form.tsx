"use client";

import { loginResultSchema, loginSchema } from "@cop/contracts";
import { SimpleForm } from "@/components/simple-form";
import { callApi, openPage } from "@/lib/api";
import { pageToOpen } from "@/lib/keep";

export default function LoginForm() {
  return (
    <SimpleForm
      schema={loginSchema}
      submitLabel="Sign in"
      fields={[
        { name: "email", label: "Email", type: "email", autoComplete: "username" },
        { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
      ]}
      onSubmit={async (values) => {
        const { mfaRequired } = await callApi("POST", "/auth/login", loginResultSchema, values);
        openPage(mfaRequired ? "/two-step" : pageToOpen());
      }}
    />
  );
}
