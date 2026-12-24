import { formatTaka } from "@cop/contracts";
import { ArrowRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo, Mark } from "@/components/brand";
import { EXAMPLE, Flow, Parts } from "@/components/flow";
import { ThemeButton } from "@/components/theme";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Facts, Table } from "@/components/ui/data";
import { DESCRIPTION, OPEN_GRAPH, SITE_NAME, SITE_URL, SOURCE_URL } from "@/lib/site";
import { FEATURE_ART, FEATURE_GLYPHS, Joint, KIND_ART, STEP_ART } from "./art";

export const metadata: Metadata = { alternates: { canonical: "/" }, openGraph: { ...OPEN_GRAPH, url: "/" } };

const taka = (poisha: string) => `৳${formatTaka(poisha)}`;

const KINDS = [
  ["Investment groups", "Pool money, invest it and share the profit.", ["Funds and units", "Investments and their value", "Profit sharing"]],
  ["Sports clubs", "Know who plays, who paid and who came.", ["Member register and fees", "Teams, matches and results", "Attendance at practice"]],
  ["Social and cultural clubs", "Plan the year and keep the cash box honest.", ["Member register and fees", "Event calendar with replies", "Money in and out"]],
  ["Associations and societies", "Hand clean records to the next committee.", ["Member register and yearly fees", "Committee, now and before", "Meetings and documents"]],
] as const;

const FEATURES = [
  ["Different amounts, paid in parts", "One person agrees to 50,000 and pays 20,000 today. The record shows what came in and what is still to come."],
  ["Fair entry for people who join later", "New units are bought at the fund's value today, so a late joiner doesn't take the gain of the people who were there first."],
  ["Two people for every money decision", "Nobody can approve their own request. Your group decides who must agree, and from what amount."],
  ["Profit split to the last poisha", "Only realized profit can be shared. The parts always add up exactly to the approved amount."],
  ["Books that balance", "Double-entry accounting runs underneath. A posted entry can't be edited, only reversed."],
  ["Bank matching", "Compare the ledger with your bank statement, line by line."],
  ["Statements for everyone", "Balance sheet, income, cash flow, and a personal statement for each shareholder. Export as CSV or save as PDF."],
  ["Private documents", "Keep agreements and receipts in one place. A second person checks each one."],
];

const STEPS = [
  ["Create your organization", "Say what it is and give it a name. You get the pages that fit."],
  ["Bring people in", "Members apply with your short name. You approve them and give each one a role. In a club, people can be on the register without an account."],
  ["Record the money", "Enter what each person paid, into a fund or as a member fee. Someone else confirms it."],
  ["See where it went", "An investment group splits its real profit. A club sees what came in, what went out and who still owes."],
];

const SAFEGUARDS = [
  ["Separate by design", "Each organization sees only its own data. The app gives the people who run this site no way to open your financial records."],
  ["A second check for sensitive actions", "Approving money or changing roles asks you to confirm that it is you. You can also protect sign-in with an authenticator app."],
  ["A log nobody can edit", "Changes record who made them and when. The app has no way to change or remove an entry in the log."],
];

const QUESTIONS = [
  [`Does ${SITE_NAME} hold our money?`, "No. It is record-keeping software. It is not a bank, a wallet or an investment adviser. Your money stays in your group's own bank account."],
  ["Can members pay online?", "No. People pay by bank transfer, cheque or cash, as they do now. You record the payment and someone else confirms it. Member fees work the same way."],
  ["Does everyone in a club need an account?", "No. The member register holds people without an account, such as children and players. Someone who has an account can be linked to their own record, and then sees their own fees and events."],
  ["Can a club also invest?", "Yes. You choose which features are on in the settings. A club can run funds, and an investment group can keep a member register. Turning a feature off hides its pages and keeps the records."],
  ["Is it ready for real money?", "Not yet. Try it with sample figures first. An independent security test and a review by an accountant have not been done yet."],
  ["What does it cost?", "Nothing. It is free for everyone, with no paid version, and the code is public on GitHub. If it helps you, you can buy the maker a coffee."],
  ["Can I be a member of more than one group?", "Yes. One account can belong to several organizations, with a different role in each."],
  ["Can we take our records out?", "Yes. Reports export as CSV files that open in Excel, and your browser can save them as PDF."],
];

const STRUCTURED = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "SoftwareApplication", name: SITE_NAME, url: SITE_URL, description: DESCRIPTION, applicationCategory: "BusinessApplication", operatingSystem: "Any, in a web browser", inLanguage: "en" },
    { "@type": "FAQPage", mainEntity: QUESTIONS.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })) },
  ],
};

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED).replaceAll("<", "\\u003c") }} />
      <main>
        <div className="stage text-foreground">
          <header className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-4 sm:px-8">
            <Link href="/"><Logo /></Link>
            <nav aria-label="Page" className="text-muted-foreground ml-auto flex gap-6 pr-4 text-sm max-md:hidden">
              <a href="#features" className="hover:text-foreground">Features</a>
              <a href="#how" className="hover:text-foreground">How it works</a>
              <a href="#security" className="hover:text-foreground">Security</a>
              <a href="#questions" className="hover:text-foreground">Questions</a>
            </nav>
            <Button asChild variant="ghost" className="max-md:ml-auto"><Link href="/login" prefetch={false}>Sign in</Link></Button>
            <ThemeButton />
          </header>
          <div className="mx-auto max-w-6xl px-4 pt-12 pb-24 sm:px-8 sm:pt-20 sm:pb-32">
            <div className="grid items-end gap-6 lg:grid-cols-[3fr_2fr] lg:gap-16">
              <h1 className="text-[clamp(2.75rem,7.5vw,5.25rem)] leading-[0.98] font-semibold tracking-[-0.035em]">Pool money together. Know who owns&nbsp;what.</h1>
              <div className="space-y-6 lg:pb-2">
                <p className="text-muted-foreground text-lg leading-relaxed">One shared record for investment groups, clubs and associations in Bangladesh. See who paid in, where the money went, and what each person gets back or still owes.</p>
                <div className="flex flex-wrap gap-3">
                  <Button asChild size="lg"><Link href="/register" prefetch={false}>Create an account <ArrowRight aria-hidden /></Link></Button>
                  <Button asChild size="lg" variant="ghost" className="max-sm:px-0"><a href="#how">How it works</a></Button>
                </div>
              </div>
            </div>
            <div className="pt-14 sm:pt-20"><Flow /></div>
          </div>
        </div>
        <Joint />

        <div className="mx-auto max-w-6xl space-y-24 px-4 pt-16 pb-24 sm:space-y-36 sm:px-8 sm:pt-24 sm:pb-36">
          <section aria-labelledby="kinds" className="space-y-10">
            <Heading id="kinds" title="Choose what you are. Get what fits.">Every kind gets double-entry books, approvals by a second person, reports and private documents. The rest depends on what you do together.</Heading>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {KINDS.map(([name, text, gets], i) => (
                <li key={name} className="bg-card flex flex-col overflow-hidden rounded-xl border">
                  <div className="bg-secondary/50 border-b px-4 py-6">{KIND_ART[i]}</div>
                  <div className="flex-1 space-y-1.5 p-5">
                    <h3 className="text-lg leading-snug font-semibold">{name}</h3>
                    <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
                    <ul className="divide-y pt-2 text-sm">{gets.map((g) => <li key={g} className="py-2">{g}</li>)}</ul>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="product" className="space-y-10">
            <Heading id="product" title="Everyone reads the same numbers">These are the app&apos;s own building blocks, filled with example data.</Heading>
            <div className="bg-secondary/60 rounded-xl border p-3 sm:p-8"><Preview /></div>
          </section>

          <section aria-labelledby="features" className="space-y-10">
            <Heading id="features" title="Built for how groups really invest">People join at different times and pay different amounts. The record keeps it fair.</Heading>
            <ul className="grid gap-4 md:grid-cols-2">
              {FEATURES.slice(0, FEATURE_ART.length).map(([name, text], i) => (
                <li key={name} className="bg-card flex flex-col overflow-hidden rounded-xl border">
                  <div className="bg-secondary/50 border-b px-4 py-8">{FEATURE_ART[i]}</div>
                  <div className="space-y-1.5 p-5 sm:p-6">
                    <h3 className="text-lg font-semibold">{name}</h3>
                    <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
            <ul className="grid gap-x-8 gap-y-10 pt-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.slice(FEATURE_ART.length).map(([name, text], i) => (
                <li key={name} className="space-y-2">
                  {FEATURE_GLYPHS[i]}
                  <h3 className="pt-2 font-semibold">{name}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="how" className="space-y-12">
            <Heading id="how" title="From the first member to clear accounts" />
            <ol className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(([name, text], i) => (
                <li key={name} className="space-y-2">
                  {STEP_ART[i]}
                  <h3 className="pt-3 text-lg font-semibold">{i + 1}. {name}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="security" className="space-y-10">
            <Heading id="security" title="Trust the group. Check the record.">The system enforces the rules, whatever anyone&apos;s role is.</Heading>
            <div className="grid gap-8 border-t pt-8 md:grid-cols-3">
              {SAFEGUARDS.map(([name, text]) => (
                <div key={name} className="space-y-2">
                  <h3 className="text-lg font-semibold">{name}</h3>
                  <p className="text-muted-foreground text-sm leading-relaxed">{text}</p>
                </div>
              ))}
            </div>
          </section>

          <section aria-labelledby="questions" className="grid gap-8 lg:grid-cols-[2fr_3fr] lg:gap-16">
            <Heading id="questions" title="Questions" />
            <div className="divide-y border-y">
              {QUESTIONS.map(([question, answer]) => (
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
        </div>

        <section aria-labelledby="start" className="stage text-foreground relative overflow-hidden">
          <Mark className="absolute top-1/2 -right-16 h-[28rem] -translate-y-1/2 opacity-15 max-md:hidden" />
          <div className="relative mx-auto max-w-6xl space-y-8 px-4 py-20 sm:px-8 sm:py-28">
            <h2 id="start" className="max-w-xl text-4xl leading-tight font-semibold tracking-tight sm:text-5xl">Try it with your own group.</h2>
            <Button asChild size="lg"><Link href="/register" prefetch={false}>Create an account <ArrowRight aria-hidden /></Link></Button>
          </div>
        </section>
      </main>
      <footer className="text-muted-foreground mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-4 px-4 py-6 text-sm sm:px-8">
        <p>{SITE_NAME} keeps records. It does not hold money, and it is not a bank or an investment adviser.</p>
        <p className="flex gap-6">
          <Link href="/support" prefetch={false} className="text-foreground font-medium underline-offset-4 hover:underline">Buy me a coffee</Link>
          <a href={SOURCE_URL} rel="noopener" className="text-foreground font-medium underline-offset-4 hover:underline">Source code (AGPL-3.0)</a>
        </p>
      </footer>
    </>
  );
}

function Heading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="max-w-2xl space-y-3">
      <h2 id={id} className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {children && <p className="text-muted-foreground text-lg leading-relaxed">{children}</p>}
    </div>
  );
}

/** The same components as the signed-in pages. */
function Preview() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle><h3>Shop fund</h3></CardTitle>
          <CardDescription>Example data</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div>
            <p className="text-muted-foreground text-sm">Worth now</p>
            <p className="text-4xl leading-tight font-semibold tracking-tight">৳1,14,000.00</p>
          </div>
          <Parts />
          <Facts items={[["Cash", "৳28,000.00"], ["Capital paid in", "৳1,00,000.00"], ["Investments, value now", "৳86,000.00"], ["Profit that can be shared", "৳8,000.00"], ["Gain on paper, not realized", "৳6,000.00"]]} />
          <Table
            head={["Shareholder", "Units", "Part", "Paid", "Still to pay"]}
            rows={EXAMPLE.map((p) => [p.name, p.percent * 10, `${p.percent}.00%`, taka(p.paid), p.name === "Imran" ? "৳5,000.00" : "৳0.00"])}
            foot={["Total", "1,000", "100.00%", "৳1,00,000.00", "৳5,000.00"]}
          />
        </CardContent>
      </Card>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:max-lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle><h3>Share ৳8,000.00 of profit</h3></CardTitle>
            <CardDescription>Example data. Nusrat asked, so she can&apos;t approve it.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Table head={["Shareholder", "Profit"]} rows={EXAMPLE.map((p) => [p.name, taka(p.profit)])} />
            <ul className="divide-y border-t text-sm">
              <li className="flex items-center justify-between py-2.5">Tanvir, finance manager <Badge variant="success">Approved</Badge></li>
              <li className="flex items-center justify-between py-2.5">Farhana, owner <Badge variant="warning">Waiting</Badge></li>
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><h3>Payment from Imran</h3></CardTitle>
            <CardDescription>Example data. The journal entry behind it.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table head={["Account", "Debit", "Credit"]} rows={[["Bank", "15,000.00", ""], ["Capital", "", "15,000.00"]]} foot={["Total", "15,000.00", "15,000.00"]} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
