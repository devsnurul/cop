import { Flow } from "@/components/flow";
import { guide, Limits, Page, Points, Section, type Question } from "@/components/guide";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/data";
import { guidePage } from "@/lib/site";

const ABOUT = guide("/club-accounts");
export const metadata = guidePage("/club-accounts");

const QUESTIONS: Question[] = [
  ["What if someone pays only a part of the fee?", "Record what they paid. The fee stays open with the rest. One payment can also cover several months."],
  ["Can we let someone off a fee?", "Yes. The treasurer asks to waive it and gives a reason, and someone else approves. What was already paid stays on record."],
  ["When does a fee count as income?", "When it is paid, not when it is charged. What people still owe is shown on its own, so unpaid fees never look like money you have."],
  ["What if the treasurer makes a mistake?", "A recorded payment can't be edited or deleted. It is reversed with a reason, a second person approves that too, and both lines stay visible."],
  ["Can we bring our members from Excel?", "Yes. Import an Excel or CSV file with English headings such as Name, and check every line before it is saved. A register holds up to 1,000 people."],
  ["Can we check it against the bank?", "Yes. Import the lines of your bank statement as a file and match them with the books, one by one."],
];

export default function ClubAccounts() {
  return (
    <Page
      {...ABOUT} title="Club accounts and fees that survive a new committee" questions={QUESTIONS}
      lead="For the treasurer of a club, an alumni group or an association. See who paid the membership fee, who still owes, and where every taka went. When your term ends, the books are ready for the next person."
      top={
        <Flow
          heads={["Came in", "Went out"]} middle={["This year", "৳1,20,000", "in and accounted for"]}
          from={[{ name: "Member fees", percent: 60, amount: "৳72,000" }, { name: "Sponsors", percent: 25, amount: "৳30,000" }, { name: "Tickets", percent: 15, amount: "৳18,000" }]}
          to={[{ name: "Events", percent: 40, amount: "৳48,000" }, { name: "Equipment", percent: 25, amount: "৳30,000" }, { name: "Rent", percent: 20, amount: "৳24,000" }, { name: "Still there", percent: 15, amount: "৳18,000" }]}
        >Example data. One year of a small club, from the first fee to what is left.</Flow>
      }
    >
      <Section id="problem" title="Nobody took the money. Nobody can prove it either." intro="An argument about club money is often about a missing record.">
        <Points items={[
          ["The notebook moves house", "The old treasurer has it. Or the one before. The new committee starts from a number that someone remembers."],
          ["Paid, but not written down", "A member handed over cash at the picnic. Three months later you ask for it again, and it gets awkward."],
          ["One person knows everything", "The treasurer collects, writes and reports alone. Even an honest person can't show that it is right."],
        ]} />
      </Section>

      <Section id="example" title="Charge once. See who still owes." intro="A club has 30 members and a fee of ৳500 a month. The treasurer charges January to everyone in one go.">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle><h3>January fee</h3></CardTitle>
              <CardDescription>Example data. Charging January again skips everyone who already has it.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table
                head={["Members", "Paid", "Still to pay"]}
                rows={[["22 paid all of it", "৳11,000", "৳0"], ["3 paid ৳300", "৳900", "৳600"], ["5 paid nothing yet", "৳0", "৳2,500"]]}
                foot={["30 members, ৳15,000", "৳11,900", "৳3,100"]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle><h3>New Year programme</h3></CardTitle>
              <CardDescription>Example data. Income and spending can name the event they were for.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table head={["What", "Taka"]} rows={[["Tickets", "24,000"], ["Sponsors", "15,000"], ["Stage and sound", "− 21,000"], ["Food", "− 12,500"]]} foot={["Left over", "5,500"]} />
            </CardContent>
          </Card>
        </div>
      </Section>

      <Section id="handover" title="What the next committee receives" intro="The new treasurer gets the role, and yours ends. Nothing has to be copied.">
        <Points items={[
          ["The register", "Every member, their number and category, when they joined and when they left."],
          ["The open fees", "Who owes what, for which month or year, and what is late."],
          ["The history", "Each payment with its date and reference, who entered it and who approved it."],
          ["The papers", "Agreements and receipts as private files, and the committee posts of past terms."],
        ]} />
      </Section>

      <Section id="limits" title="Is it right for your club or association?">
        <Limits
          does={["Fees once, monthly, quarterly or yearly", "Donations, sponsors, tickets, rent and other money", "A second person for every payment, cost and correction", "Income statement, balance sheet and cash flow, with CSV export", "Events, meetings and committee posts"]}
          not={["Collect fees online, or check bKash payments by itself", "Print money receipts", "File tax or government forms", "Run payroll or keep stock", "Handle loans or savings with interest"]}
        />
      </Section>
    </Page>
  );
}
