import { AuthPage } from "@/components/auth-page";
import { LinkAction } from "@/components/link-action";

export default function Page() {
  return (
    <AuthPage title="Confirm your email" description="One click and your account is ready.">
      <LinkAction path="/auth/verify-email" label="Confirm my email" success="Your email is confirmed. You can sign in now." />
    </AuthPage>
  );
}
