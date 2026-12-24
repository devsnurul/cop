import { AuthPage } from "@/components/auth-page";
import { Button } from "@/components/ui/button";
import { privatePage } from "@/lib/site";

export const metadata = privatePage("No connection");

/** Shown by public/sw.js in place of a page that can't be reached. An empty link opens the address that was asked for. */
export default function Page() {
  return (
    <AuthPage title="You are offline" description="Joint Venture needs a connection to show your group's records. Check your internet and try again.">
      <Button asChild><a href="">Try again</a></Button>
    </AuthPage>
  );
}
