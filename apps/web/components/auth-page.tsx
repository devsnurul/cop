import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand";
import { Bands } from "@/components/flow";
import { ThemeButton } from "@/components/theme";

export function AuthPage({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-5 py-5 sm:px-10 sm:py-8">
        <header className="flex items-center justify-between">
          <Link href="/" prefetch={false}><Logo /></Link>
          <ThemeButton />
        </header>
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 py-10">
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
            {description && <p className="text-muted-foreground">{description}</p>}
          </div>
          <div className="space-y-5 [&_button[type=submit]]:h-10 [&_button[type=submit]]:w-full">{children}</div>
        </main>
      </div>
      <aside className="stage text-foreground hidden flex-col justify-between overflow-hidden p-12 lg:flex">
        <p className="max-w-md text-4xl leading-[1.05] font-semibold tracking-tight">Pool money together. Know who owns&nbsp;what.</p>
        <div aria-hidden className="-mx-12 flex items-center">
          <Bands className="reveal" />
          <div className="bg-primary relative -mx-px h-40 w-24 shrink-0 rounded-sm" />
          <Bands className="reveal reveal-late -scale-x-100" />
        </div>
        <p className="text-muted-foreground max-w-sm text-sm">Records for investment groups, clubs and associations. Your money stays in your own bank account.</p>
      </aside>
    </div>
  );
}
