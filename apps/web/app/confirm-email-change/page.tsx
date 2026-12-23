import { AuthPage } from "@/components/auth-page";
import { LinkAction } from "@/components/link-action";

export default function Page() {
  return (
    <AuthPage title="Confirm your new email" description="Your account changes to this address 72 hours after you asked for it.">
      <LinkAction path="/auth/email-change/confirm" label="Confirm this address" success="This address is confirmed. Until the change happens, keep signing in with your old email." />
    </AuthPage>
  );
}
