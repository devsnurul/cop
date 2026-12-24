import { FEATURE_ART } from "@/app/art";
import { guide, Limits, Page, Points, Section, type Question } from "@/components/guide";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Facts, Table } from "@/components/ui/data";
import { guidePage } from "@/lib/site";

const ABOUT = guide("/investment-club-software");
export const metadata = guidePage("/investment-club-software");

const QUESTIONS: Question[] = [
  ["Does everyone have to pay the same amount?", "No. Each person can agree to a different amount and pay it in parts. In a fund whose units follow the money, people get units only for what arrived and was approved. The rest shows as still to pay."],
  ["Is it only for company shares?", "No. A fund can hold land, a shop, goods, shares or anything else your group invests in. You enter what each one is worth and how you valued it."],
  ["What happens when someone leaves?", "They are paid for their units from realized value only. A gain that exists on paper stays in the fund, and a loss on paper lowers the payment. So someone who leaves early can get back less than they paid."],
  ["Can we start from our old records?", "Yes. You can upload opening balances from an Excel or CSV file for a fund that is still empty. A second person approves them before anything is recorded."],
  ["Can we use it to collect money from the public?", "It is made for people who already invest together. Collecting and investing other people's money can need permission in Bangladesh, and software can't give you that. Ask a lawyer before you start."],
  ["What does it cost?", "Nothing. There is no paid version, and the source code is public under the AGPL license."],
];

export default function InvestmentClubs() {
  return (
    <Page
      {...ABOUT} title="Investment club software that is fair to the person who joins late" questions={QUESTIONS}
      lead="When friends, colleagues or cousins invest together, one question decides everything: who owns how much today? Joint Venture keeps the answer in units, so it stays clear whoever joins and whenever they pay."
      top={
        <Card>
          <CardContent className="grid items-center gap-8 md:grid-cols-2">
            {FEATURE_ART[1]}
            <div className="space-y-5">
              <Facts items={[["A unit at the start", "৳100"], ["A unit today", "৳120"], ["Karim pays in", "৳60,000"], ["Karim gets", "500 units"]]} />
              <p className="text-muted-foreground text-sm">Example data. Karim buys at the height the fund has now, so nobody&apos;s earlier gain moves to him.</p>
            </div>
          </CardContent>
        </Card>
      }
    >
      <Section id="problem" title="Where a shared spreadsheet goes wrong" intro="The sums are easy in the first month. Then real life happens.">
        <Points items={[
          ["Someone joins after the fund has grown", "If the sheet counts only the taka paid in, the new person takes a piece of a gain that the others made."],
          ["A promise is written down as money", "Someone agreed to ৳50,000 and paid ৳20,000. Six months later nobody remembers which number is in the total."],
          ["A paper gain is shared as profit", "The land is worth more, but nobody has sold it. Pay that out as profit and the cash is gone."],
        ]} />
      </Section>

      <Section id="example" title="Karim joins late. What is his part?" intro="Your group put in ৳1,00,000 and holds 1,000 units, bought at ৳100 each. The fund is now worth ৳1,20,000. Karim brings ৳60,000.">
        <Card>
          <CardHeader>
            <CardTitle><h3>Two ways to count, two very different answers</h3></CardTitle>
            <CardDescription>Example data. After Karim pays, the fund is worth ৳1,80,000.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <Table
              head={["How you count", "Karim's part", "Worth on the day he joins"]}
              rows={[["By units, at today's value", "500 of 1,500 units, 33.33%", "৳60,000"], ["By taka paid in", "60,000 of 1,60,000, 37.5%", "৳67,500"]]}
            />
            <p className="max-w-prose leading-relaxed">With the second way, <strong>৳7,500 that the others earned moves to Karim on his first day</strong>. Joint Venture counts the first way. If Karim pays only ৳24,000 now, he gets 200 units, and ৳36,000 shows as still to pay.</p>
          </CardContent>
        </Card>
      </Section>

      <Section id="how" title="From the first payment to shared profit">
        <Points numbered items={[
          ["Open a fund", "Choose whether units follow the money people pay, or whether everyone's part is agreed once and stays fixed."],
          ["Record what people pay", "Bank transfer, cheque or cash, with the reference. Someone else checks and approves each payment. Then the units appear."],
          ["Add what you invest in", "Enter the cost, the income, the expenses and what it is worth now. New units need a valuation from the last 90 days, unless your group sets another limit."],
          ["Share the profit you really made", "Only realized profit can be shared. The split follows the units and adds up exactly to the approved amount."],
        ]} />
      </Section>

      <Section id="limits" title="Is it right for your group?">
        <Limits
          does={["Keeps funds, units and each person's part, now and in the past", "Shows who still has to pay, and how much", "Keeps realized profit apart from a gain on paper", "Needs a second person for every money decision", "Gives each shareholder a personal statement, and exports reports as CSV"]}
          not={["Hold your money, or take payments online", "Buy or sell shares, or connect to a broker or a stock exchange", "Tell you what to invest in, or promise any return", "Replace a written agreement between the members", "Give loans or work out interest"]}
        />
      </Section>
    </Page>
  );
}
