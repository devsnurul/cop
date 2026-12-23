import Link from "next/link";
import { AuthPage } from "@/components/auth-page";
import { GoogleButton } from "@/components/google-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { LoginForm } from "./login-form";

export default async function Page({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const { error } = await searchParams;
  return (
    <AuthPage title="Sign in">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {error === "account_not_linked"
              ? "This email already has an account. Sign in with your password, then add Google in your security settings."
              : "Google sign-in did not finish. Please try again."}
          </AlertDescription>
        </Alert>
      )}
      <LoginForm />
      <GoogleButton />
      <div className="flex justify-between text-sm">
        <Link className="underline underline-offset-4" href="/forgot-password">
          Forgot password?
        </Link>
        <Link className="underline underline-offset-4" href="/register">
          Create an account
        </Link>
      </div>
    </AuthPage>
  );
}
