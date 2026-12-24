import { Flow } from "@/components/flow";
import { guide, Page, Points, Section, type Question } from "@/components/guide";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/data";
import { guidePage } from "@/lib/site";

const ABOUT = guide("/profit-sharing");
export const metadata = guidePage("/profit-sharing");

const QUESTIONS: Question[] = [
  ["What is the formula for sharing profit?", "Your profit = the profit to share × your units ÷ all units. If nobody joined or left and everyone paid at the start, you can use the taka each person paid in place of units."],
  ["Should we share all of the profit?", "You don't have to. Many groups keep a part for the next purchase or a bad month. Decide the amount first, then split it."],
  ["What if we made a loss?", "Then there is nothing to share. In Joint Venture, a loss is carried forward: later profit has to cover it before anything can be shared."],
  ["Can one partner get more than their part?", "Yes, if everyone agreed to it. Pay for work as an expense, agree on fixed parts at the start, or enter the amounts by hand. In Joint Venture they must add up exactly, and a second person approves them."],
  ["Is this tax or legal advice?", "No. It shows how the sums work. For tax, and for what the law says when partners have no written agreement, ask an accountant or a lawyer in Bangladesh."],
];

const PARTNERS = [{ name: "Rahim", percent: 50, paid: "৳2,00,000", profit: "৳25,000" }, { name: "Karima", percent: 37.5, paid: "৳1,50,000", profit: "৳18,750" }, { name: "Sumon", percent: 12.5, paid: "৳50,000", profit: "৳6,250" }];

export default function ProfitSharing() {
  return (
    <Page
      {...ABOUT} title="How to split profit when partners paid different amounts" questions={QUESTIONS}
      lead="Work out the profit you really made, decide how much to keep, and split the rest by what each person owns. You can do it on paper. Here are the steps, with every sum written out."
      top={<Flow from={PARTNERS.map((p) => ({ ...p, amount: p.paid }))} to={PARTNERS.map((p) => ({ ...p, amount: p.profit }))} middle={["Shop", "৳4,00,000", "shares ৳50,000"]}>Example data. Three partners pay in 50%, 37.5% and 12.5% of the money, and get the same parts of the profit.</Flow>}
    >
      <Section id="steps" title="Split the profit in three steps" intro="Rahim, Karima and Sumon run a shop together. This is their year.">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle><h3>1. Find the profit you really made</h3></CardTitle>
              <CardDescription>Example data. Count only what was sold and paid.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table head={["What", "Taka"]} rows={[["Sales", "5,20,000"], ["What the sold goods cost", "− 4,20,000"], ["Rent, wages and transport", "− 36,000"]]} foot={["Profit", "64,000"]} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle><h3>2. Decide what to keep</h3></CardTitle>
              <CardDescription>Example data. The partners keep some for new stock.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table head={["What", "Taka"]} rows={[["Profit", "64,000"], ["Kept in the business", "− 14,000"]]} foot={["To share", "50,000"]} />
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle><h3>3. Multiply by each person&apos;s part</h3></CardTitle>
              <CardDescription>Amount to share × what you paid ÷ what everyone paid</CardDescription>
            </CardHeader>
            <CardContent>
              <Table
                head={["Partner", "Paid in", "Part", "The sum", "Profit"]}
                rows={[["Rahim", "৳2,00,000", "50%", "50,000 × 2,00,000 ÷ 4,00,000", "৳25,000"], ["Karima", "৳1,50,000", "37.5%", "50,000 × 1,50,000 ÷ 4,00,000", "৳18,750"], ["Sumon", "৳50,000", "12.5%", "50,000 × 50,000 ÷ 4,00,000", "৳6,250"]]}
                foot={["Total", "৳4,00,000", "100%", "", "৳50,000"]}
              />
            </CardContent>
          </Card>
        </div>
      </Section>

      <Section id="capital" title="Keep capital and profit apart" intro="Getting your own money back is not profit.">
        <p className="max-w-prose text-lg leading-relaxed">Say the partners take ৳1,50,000 out of the bank at the end of the year. Of that, ৳50,000 is the profit above. The other ৳1,00,000 is their own capital coming home, and the business has ৳3,00,000 of capital left. Write them on two lines. If you call all of it profit, the shop looks far better than it is, and next year starts with less money than anyone expected.</p>
      </Section>

      <Section id="cases" title="When the simple split isn't fair">
        <Points items={[
          ["Someone joined in the middle of the year", <>Use units. Divide what the business is worth by the units people hold. That is today&apos;s price, and the new person buys at it. <a href="/investment-club-software#example" className="text-primary font-medium underline underline-offset-4">See the example with Karim</a>.</>],
          ["One partner does the daily work", "Pay for the work first, as an expense. If Sumon gets ৳10,000 for running the shop, ৳40,000 is left to share: ৳20,000, ৳15,000 and ৳5,000. Sumon takes home ৳15,000 in all."],
          ["Money and work are both a contribution", "Agree on fixed parts before you start, such as 40% for the person who works and 60% for the one who pays. Write it down and sign it."],
          ["The sum doesn't come out even", "৳1,00,000 for three equal partners is ৳33,333.34, ৳33,333.33 and ৳33,333.33. One person gets the extra poisha, so the parts still add up."],
        ]} />
      </Section>

      <Section id="app" title="Or let the record do the sums" intro="Joint Venture is free software that follows these same rules.">
        <Points items={[
          ["It knows who owns what", "Parts come from the units people hold, so late joiners and part payments are already counted."],
          ["It stops at the real profit", "You can't share a gain that is only on paper, or the same profit twice."],
          ["It asks a second person", "Whoever asks to share the profit can't approve it. The amounts are locked to what was approved."],
        ]} />
        <p className="text-muted-foreground max-w-prose leading-relaxed">It keeps records only. It doesn&apos;t hold or send money, count stock, or take payments online. You pay people as you do now, and then record it.</p>
      </Section>
    </Page>
  );
}
