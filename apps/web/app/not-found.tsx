import type { Metadata } from "next";
import Link from "next/link";
import { AuthPage } from "@/components/auth-page";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

// Next.js's own page uses inline styles, which our content policy blocks.
export default function NotFound() {
  return (
    <AuthPage title="Page not found" description="The address may be wrong, or the page was moved.">
      <div className="flex flex-wrap gap-3">
        <Button asChild><Link href="/organizations" prefetch={false}>Go to your organizations</Link></Button>
        <Button asChild variant="outline"><Link href="/" prefetch={false}>Home page</Link></Button>
      </div>
    </AuthPage>
  );
}
