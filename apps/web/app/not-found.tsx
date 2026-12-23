import Link from "next/link";
import { AuthPage } from "@/components/auth-page";

// Next.js's own page uses inline styles, which our content policy blocks.
export default function NotFound() {
  return (
    <AuthPage title="Page not found">
      <Link href="/organizations" className="underline underline-offset-4">
        Go to your organizations
      </Link>
    </AuthPage>
  );
}
