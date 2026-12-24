import { Strips } from "@/components/flow";
import { guide, Limits, Page, Points, Section, type Question } from "@/components/guide";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Facts, Table } from "@/components/ui/data";
import { guidePage } from "@/lib/site";

const ABOUT = guide("/sports-club-management");
export const metadata = guidePage("/sports-club-management");

const QUESTIONS: Question[] = [
  ["Which sports does it work for?", "Any sport with teams and matches. You type the name of the sport, the positions and the shirt numbers yourself. A result is one score for each side, with room for a note such as the overs."],
  ["Do players and children need an account?", "No. They can be in the member register without one. A player who has an account can be linked to their own record, and then sees their own fees and replies to events."],
  ["How many members can a club have?", "Up to 1,000 people in one register. You can type them in or import an Excel or CSV file."],
  ["Can parents get an SMS when practice is cancelled?", "Yes, if your club connects its own SMS or email service and turns this on. Your club pays that company for the messages. It is off until you choose it, and each person can be left out."],
  ["Who can see phone numbers and birthdays?", "Only the people who keep the register, and the member who is linked to that record. Others who may open the register see the list without private details."],
  ["Can members pay by bKash in the app?", "No, there are no online payments. People pay as they do now. You record the amount and the transaction number, and someone else approves it."],
];

const came = (missed: number[]) => Array.from({ length: 8 }, (_, i) => !missed.includes(i));

export default function SportsClubs() {
  return (
    <Page
      {...ABOUT} title="Sports club management: who plays, who paid, who came" questions={QUESTIONS}
      lead="Your cricket or football club runs on a register, a fee notebook and a very long group chat. Put members, fees, teams, matches and attendance in one free app instead."
      top={
        <Card>
          <CardHeader>
            <CardTitle><h2>Eight Friday practices</h2></CardTitle>
          </CardHeader>
          <CardContent>
            <Strips rows={[
              { name: "Arif", pieces: came([]), total: "8 of 8" }, { name: "Sabbir", pieces: came([4]), total: "7 of 8" }, { name: "Mitu", pieces: came([1, 6]), total: "6 of 8" },
              { name: "Rakib", pieces: came([2, 3, 5]), total: "5 of 8" }, { name: "Tania", pieces: came([0, 1, 2, 3]), total: "4 of 8" },
            ]}>Example data. The coach notes who came, and the count is on each player&apos;s page when it is time to pick the team.</Strips>
          </CardContent>
        </Card>
      }
    >
      <Section id="problem" title="The match is on Friday. The answers are in five places.">
        <Points items={[
          ["Who is coming?", "Forty messages, eleven thumbs up, and nobody knows if that means yes. Here, people answer yes, no or maybe, and you see the count."],
          ["Who has paid this month?", "The notebook is at the treasurer's house. Here, one page shows every open fee and the ones that are late."],
          ["What did we spend on the ground?", "The money came from someone's pocket. Here, each cost is recorded, and a second person approves it."],
        ]} />
      </Section>

      <Section id="example" title="One month at a small club" intro="34 players, two fees, one sponsor. Here is the month in figures.">
        <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
          <Card>
            <CardHeader>
              <CardTitle><h3>Monthly fees</h3></CardTitle>
              <CardDescription>Example data. Fees can be charged to everyone, or to one category.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table
                head={["Category", "Players", "Fee", "Charged", "Paid", "Still to pay"]}
                rows={[["Senior", "14", "৳500", "৳7,000", "৳6,000", "৳1,000"], ["Junior", "20", "৳300", "৳6,000", "৳4,900", "৳1,100"]]}
                foot={["Total", "34", "", "৳13,000", "৳10,900", "৳2,100"]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle><h3>In and out</h3></CardTitle>
              <CardDescription>Example data</CardDescription>
            </CardHeader>
            <CardContent>
              <Table head={["What", "Taka"]} rows={[["Fees that were paid", "10,900"], ["Sponsor", "5,000"], ["Ground", "− 6,000"], ["Balls and nets", "− 1,800"]]} foot={["More in than out", "8,100"]} />
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle><h3>First team, football</h3></CardTitle>
              <CardDescription>Example data. Enter the score of each match, and the season adds itself up.</CardDescription>
            </CardHeader>
            <CardContent><Facts items={[["Played", 10], ["Won", 6], ["Drawn", 1], ["Lost", 3], ["Scored", 17], ["Against", 11]]} /></CardContent>
          </Card>
        </div>
      </Section>

      <Section id="how" title="Everyone does their own part">
        <Points items={[
          ["The secretary", "Keeps the member register, plans events and records who is on the committee."],
          ["The treasurer", "Charges the monthly fee to everyone at once, and records payments, sponsors and spending. Someone else approves."],
          ["The coach", "Plans a practice that repeats every week, picks the squad, and notes who came."],
        ]} />
      </Section>

      <Section id="limits" title="Is it right for your club?">
        <Limits
          does={["Member register with categories such as senior and junior", "Fees once, monthly, quarterly or yearly, with part payments", "Practices, matches, replies and attendance", "Teams with squads, shirt numbers and results", "Committee posts, now and before"]}
          not={["Take fees online", "Show live scores ball by ball", "Run a league table or a tournament draw", "Book grounds or sell tickets", "Print money receipts"]}
        />
      </Section>
    </Page>
  );
}
