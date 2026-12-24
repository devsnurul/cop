import Link from "next/link";
import { Logo } from "@/components/brand";
import { CopyButton } from "@/components/copy-button";
import { ThemeButton } from "@/components/theme";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { publicPage, SITE_NAME, SOURCE_URL } from "@/lib/site";

export const metadata = publicPage("Buy me a coffee", "/support", `${SITE_NAME} is free for everyone. If it helps your group, you can send a small gift by bKash or Nagad.`);

/** The owner's personal bKash and Nagad account, published at their request. */
const NUMBER = "01715494846";

export default function Page() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-4 sm:px-8">
      <header className="flex items-center justify-between py-4">
        <Link href="/" prefetch={false}><Logo /></Link>
        <ThemeButton />
      </header>
      <main className="mx-auto w-full max-w-xl flex-1 space-y-8 py-12 sm:py-20">
        <div className="space-y-3">
          <h1 className="text-4xl leading-tight font-semibold tracking-tight">Buy me a coffee</h1>
          <p className="text-muted-foreground text-lg leading-relaxed">{SITE_NAME} is free for everyone, and nothing is locked. If it helps your group, you can send a small gift of any amount.</p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle><h2>bKash or Nagad</h2></CardTitle>
            <CardDescription>The same number works for both. It is a personal account.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <p className="text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">{NUMBER}</p>
            <CopyButton text={NUMBER} label="Copy the number" />
            <ol className="list-decimal space-y-1.5 border-t pt-5 pl-5 text-sm">
              <li>Open your bKash or Nagad app.</li>
              <li>Choose <strong>Send Money</strong>, not Payment.</li>
              <li>Paste the number, enter any amount and confirm in the app.</li>
            </ol>
          </CardContent>
        </Card>
        <p className="text-sm leading-relaxed"><strong>This is only a gift to the person who makes this site.</strong> It is not a deposit in any fund or group, and it buys no shares or extra features. Never send your group&apos;s money to this number. We never ask for your PIN or a code.</p>
        <p className="text-muted-foreground text-sm">You can also help by reading the code or reporting a problem <a href={SOURCE_URL} rel="noopener" className="text-primary font-medium underline underline-offset-4">on GitHub</a>.</p>
      </main>
    </div>
  );
}
