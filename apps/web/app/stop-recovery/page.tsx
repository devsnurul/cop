import { AuthPage } from "@/components/auth-page";
import { LinkAction } from "@/components/link-action";

export default function Page() {
  return (
    <AuthPage title="Stop the 2FA reset" description="2FA on the account stays as it is.">
      <LinkAction path="/auth/mfa/lost/stop" label="Stop the reset" success="The reset is stopped. If someone else asked for it, the account owner should change their password." />
    </AuthPage>
  );
}
