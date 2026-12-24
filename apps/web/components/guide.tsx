import { ArrowRight, Check, Plus, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand";
import { ThemeButton } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GUIDES, type Guide, type Lang } from "@/lib/guides";
import { EARLY_ACCESS, SITE_NAME, SITE_URL, SOURCE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

const WORDS = {
  en: {
    home: "Home", where: "Where you are", signIn: "Sign in", install: "Install the app", twin: "এই পাতা বাংলায়", fits: "What it does", not: "What it doesn't do", questions: "Questions", more: "More for your group",
    pages: "Pages", start: "Pool money together. Know who owns what.", legal: `${SITE_NAME} keeps records. It does not hold money, and it is not a bank or an investment adviser.`, coffee: "Buy me a coffee", source: "Source code (AGPL-3.0)",
    trial: "This is a free trial version. An independent security test and a review by an accountant have not been done yet, so try it with sample figures and don't rely on it for real money yet.",
  },
  bn: {
    home: "প্রথম পাতা (ইংরেজি)", where: "আপনি এখন যেখানে", signIn: "সাইন ইন", install: "অ্যাপ ইনস্টল করুন", twin: "This page in English", fits: "যা যা করে", not: "যা করে না", questions: "প্রশ্ন ও উত্তর", more: "আরও পড়ুন",
    pages: "পাতাগুলো", start: "টাকা সবার। হিসাবও সবার সামনে।", legal: `${SITE_NAME} শুধু হিসাব রাখে। এটি টাকা জমা রাখে না, এটি ব্যাংক বা বিনিয়োগ পরামর্শক নয়।`, coffee: "Buy me a coffee", source: "সোর্স কোড (AGPL-3.0)",
    trial: "এটি একটি ফ্রি পরীক্ষামূলক সংস্করণ। স্বাধীন নিরাপত্তা পরীক্ষা ও হিসাবরক্ষকের পর্যালোচনা এখনো হয়নি। তাই নমুনা অঙ্ক দিয়ে চালিয়ে দেখুন, আসল টাকার হিসাবের জন্য এখনই এর ওপর নির্ভর করবেন না।",
  },
} as const;

export type Question = readonly [question: string, answer: string];

/** Data for search engines. Everything in it is also written on the page. */
export const Structured = ({ graph }: { graph: object[] }) => (
  <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replaceAll("<", "\\u003c") }} />
);
export const faqData = (questions: readonly Question[], lang: Lang = "en") => ({ "@type": "FAQPage", inLanguage: lang, mainEntity: questions.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })) });
export const crumbData = (path: string, name: string, home: string = WORDS.en.home) => ({
  "@type": "BreadcrumbList",
  itemListElement: [{ "@type": "ListItem", position: 1, name: home, item: SITE_URL }, { "@type": "ListItem", position: 2, name, item: SITE_URL + path }],
});

export function SiteHeader({ links = [], lang = "en" }: { links?: readonly (readonly [href: string, label: string])[]; lang?: Lang }) {
  return (
    <header className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-4 sm:px-8">
      <Link href="/" prefetch={false} aria-label={`${SITE_NAME}, ${WORDS[lang].home}`}><Logo /></Link>
      {links.length > 0 && (
        <nav aria-label="Main" className="text-muted-foreground ml-auto flex gap-6 pr-4 text-sm max-md:hidden">
          {links.map(([href, label]) => <a key={href} href={href} className="hover:text-foreground">{label}</a>)}
        </nav>
      )}
      <Button asChild variant="ghost" className={links.length > 0 ? "max-md:ml-auto" : "ml-auto"}><Link href="/login" prefetch={false}>{WORDS[lang].signIn}</Link></Button>
      <ThemeButton />
    </header>
  );
}

const FOOTER_LINK = "text-foreground underline-offset-4 hover:underline";
export function SiteFooter({ lang = "en" }: { lang?: Lang }) {
  const words = WORDS[lang];
  return (
    <footer className="text-muted-foreground mx-auto max-w-6xl space-y-6 px-4 py-10 text-sm sm:px-8">
      <nav aria-label={words.pages}>
        <ul className="flex flex-wrap gap-x-6 gap-y-3">
          <li><Link href="/install" prefetch={false} className={cn(FOOTER_LINK, "font-medium")}>{words.install}</Link></li>
          {GUIDES.map((g) => <li key={g.path} lang={g.lang === lang ? undefined : g.lang}><Link href={g.path} prefetch={false} className={FOOTER_LINK}>{g.name}</Link></li>)}
        </ul>
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-t pt-6">
        <p>{words.legal}</p>
        <p className="flex flex-wrap gap-x-6 gap-y-3">
          <Link href="/support" prefetch={false} className={cn(FOOTER_LINK, "font-medium")}>{words.coffee}</Link>
          <a href={SOURCE_URL} rel="noopener" className={cn(FOOTER_LINK, "font-medium")}>{words.source}</a>
        </p>
      </div>
    </footer>
  );
}

export function EarlyAccess({ lang = "en", children }: { lang?: Lang; children?: ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Button asChild size="lg"><Link href="/register" prefetch={false}>{EARLY_ACCESS[lang].button} <ArrowRight aria-hidden /></Link></Button>
        {children}
      </div>
      <p className="text-muted-foreground max-w-md text-sm leading-relaxed">{EARLY_ACCESS[lang].note}</p>
    </div>
  );
}

export function Heading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="max-w-2xl space-y-3">
      <h2 id={id} className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {children && <p className="text-muted-foreground text-lg leading-relaxed">{children}</p>}
    </div>
  );
}
export const Section = ({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) => (
  <section aria-labelledby={id} className="space-y-8 sm:space-y-10">
    <Heading id={id} title={title}>{intro}</Heading>
    {children}
  </section>
);

export function Questions({ items, lang = "en" }: { items: readonly Question[]; lang?: Lang }) {
  return (
    <section aria-labelledby="questions" className="grid gap-8 lg:grid-cols-[2fr_3fr] lg:gap-16">
      <Heading id="questions" title={WORDS[lang].questions} />
      <div className="divide-y border-y">
        {items.map(([question, answer]) => (
          <details key={question} className="group">
            <summary className="flex list-none items-center justify-between gap-4 py-4 font-medium">
              {question}
              <Plus aria-hidden className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-45" />
            </summary>
            <p className="text-muted-foreground max-w-prose pb-5 leading-relaxed">{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** Short points beside each other, each with a name. With `numbered`, they are steps. */
export function Points({ items, numbered = false, lang = "en" }: { items: readonly (readonly [name: string, text: ReactNode])[]; numbered?: boolean; lang?: Lang }) {
  const List = numbered ? "ol" : "ul";
  return (
    <List className={cn("grid gap-x-10 gap-y-8 border-t pt-8", items.length % 3 === 0 ? "md:grid-cols-3" : "md:grid-cols-2")}>
      {items.map(([name, text], i) => (
        <li key={name} className="space-y-2">
          <h3 className="text-lg font-semibold">{numbered && `${(i + 1).toLocaleString(lang)}. `}{name}</h3>
          <div className="text-muted-foreground leading-relaxed">{text}</div>
        </li>
      ))}
    </List>
  );
}

/** What fits and what doesn't, with equal room for both. */
export function Limits({ does, not, lang = "en" }: { does: readonly string[]; not: readonly string[]; lang?: Lang }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {([[WORDS[lang].fits, does, Check, "text-success"], [WORDS[lang].not, not, X, "text-destructive"]] as const).map(([title, lines, Icon, tint]) => (
        <Card key={title}>
          <CardHeader><CardTitle><h3>{title}</h3></CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-3">
              {lines.map((line) => <li key={line} className="flex gap-3 leading-relaxed"><Icon aria-hidden className={cn("mt-1.5 size-4 shrink-0", tint)} />{line}</li>)}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** The frame of a public page: where you are, the top part, the page itself, its questions, and the way in. */
export function Page({ path, name, lang = "en", twin, title, lead, top, questions, data = [], children }: {
  path: string; name: string; lang?: Lang; twin?: string; title: string; lead: ReactNode; /** The picture or example under the title. */ top?: ReactNode; questions: readonly Question[]; /** More data for search engines. */ data?: object[]; children: ReactNode;
}) {
  const words = WORDS[lang];
  // Pages in the same language first. An English page lists only those.
  const others = [...GUIDES].filter((g) => g.path !== path && g.path !== twin && (lang === "bn" || g.lang === "en")).sort((a, b) => Number(b.lang === lang) - Number(a.lang === lang)).slice(0, 4);
  return (
    <>
      <Structured graph={[crumbData(path, name, words.home), faqData(questions, lang), ...data]} />
      <main>
        <div className="stage text-foreground">
          <SiteHeader lang={lang} />
          <div className="mx-auto max-w-6xl space-y-12 px-4 pt-6 pb-16 sm:px-8 sm:pt-10 sm:pb-24">
            <div className="space-y-6">
              <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
                <nav aria-label={words.where}>
                  <ol className="flex flex-wrap gap-x-2">
                    <li><Link href="/" prefetch={false} className="hover:text-foreground underline-offset-4 hover:underline">{words.home}</Link></li>
                    <li aria-hidden>/</li>
                    <li aria-current="page" className="text-foreground">{name}</li>
                  </ol>
                </nav>
                {twin && <Link href={twin} prefetch={false} lang={lang === "bn" ? "en" : "bn"} hrefLang={lang === "bn" ? "en" : "bn"} className="text-foreground font-medium underline underline-offset-4">{words.twin}</Link>}
              </div>
              <div className="grid items-end gap-6 lg:grid-cols-[3fr_2fr] lg:gap-16">
                <h1 className="text-[clamp(2.25rem,5.5vw,4rem)] leading-[1.04] font-semibold tracking-[-0.03em]">{title}</h1>
                <div className="space-y-6">
                  <p className="text-muted-foreground text-lg leading-relaxed">{lead}</p>
                  {path !== "/install" && <EarlyAccess lang={lang} />}
                </div>
              </div>
            </div>
            {top}
          </div>
        </div>
        <div className="mx-auto max-w-6xl space-y-20 px-4 py-16 sm:space-y-28 sm:px-8 sm:py-24">
              {children}
              <Questions items={questions} lang={lang} />
              <p className="bg-secondary/60 rounded-xl border p-5 leading-relaxed sm:p-6">{words.trial}</p>
              <section aria-labelledby="more" className="space-y-6">
                <h2 id="more" className="text-2xl font-semibold tracking-tight">{words.more}</h2>
                <ul className="divide-y border-y">
                  {others.map((g) => (
                    <li key={g.path} lang={g.lang === lang ? undefined : g.lang}>
                      <Link href={g.path} prefetch={false} className="group flex items-center justify-between gap-4 py-4 font-medium">
                        <span className="underline-offset-4 group-hover:underline">{g.title}</span>
                        <ArrowRight aria-hidden className="text-primary size-4 shrink-0" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
        </div>
        <Start lang={lang} install={path !== "/install"} />
      </main>
      <SiteFooter lang={lang} />
    </>
  );
}

/** The last part of every public page. */
export const Start = ({ lang = "en", install = true, children }: { lang?: Lang; install?: boolean; children?: ReactNode }) => (
  <section aria-labelledby="start" className="stage text-foreground relative overflow-hidden">
    {children}
    <div className="relative mx-auto max-w-6xl space-y-8 px-4 py-20 sm:px-8 sm:py-24">
      <h2 id="start" className="max-w-xl text-4xl leading-tight font-semibold tracking-tight sm:text-5xl">{WORDS[lang].start}</h2>
      <EarlyAccess lang={lang}>{install && <Button asChild size="lg" variant="ghost" className="max-sm:px-0"><Link href="/install" prefetch={false}>{WORDS[lang].install}</Link></Button>}</EarlyAccess>
    </div>
  </section>
);

/** The words of a guide that also stand in its data. */
export const guide = (path: Guide["path"]) => {
  const g = GUIDES.find((one) => one.path === path) as Guide;
  return { path, name: g.name, lang: g.lang, ...("twin" in g ? { twin: g.twin } : {}) };
};
