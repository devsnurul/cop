import { AuthPage } from "@/components/auth-page";
import { LinkAction } from "@/components/link-action";

export default function Page() {
  return (
    <AuthPage title="Cancel the email change" description="Your email stays the same, and every device is signed out.">
      <LinkAction path="/auth/email-change/cancel" label="Cancel the change" success="The change is cancelled. If you did not ask for it, reset your password now." />
    </AuthPage>
  );
}
