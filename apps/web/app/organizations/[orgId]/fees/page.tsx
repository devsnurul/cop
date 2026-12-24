"use client";

import { clubSummarySchema } from "@cop/contracts";
import { useState } from "react";
import { Loaded, Pages, Section } from "@/components/app-ui";
import { DUE_STATUS, FeeList, RecordPayment, useDues, useRegister } from "@/components/fees";
import { add, Figures } from "@/components/figures";
import { Filters, Pick, SearchSelect } from "@/components/filters";
import { BOX, Table, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Tabs } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDay } from "@/lib/dates";
import { ChargeFee } from "./charge";
import { Plans } from "./plans";
import { UploadPayments } from "./upload";

export default function Page() {
  const { canAll } = useOrganization();
  return canAll("club_money.read") ? <AllFees /> : <MyFees />;
}

function AllFees() {
  const { can } = useOrganization();
  const summary = useOrgQuery("/club-money/summary", clubSummarySchema);
  return (
    <>
      <Card>
        <CardContent className="space-y-6">
          <Loaded query={summary}>
            {(s) => (
              <Figures
                items={[
                  { label: "Unpaid", value: taka(s.unpaid), note: s.unpaid === "0" ? "Nobody owes anything." : "All fees that are still open" },
                  { label: "Overdue", value: taka(s.overdue), note: s.peopleOverdue === 0 ? "Nobody is late." : <span className="text-destructive">{s.peopleOverdue} {s.peopleOverdue === 1 ? "person is" : "people are"} late</span> },
                  { label: "Paid this year", value: taka(s.fees), note: "Approved by a second person" },
                ]}
              />
            )}
          </Loaded>
          {can("club_money.create") && <div className="flex flex-wrap gap-2"><RecordPayment variant="default" size="default" /><ChargeFee /><UploadPayments /></div>}
        </CardContent>
      </Card>
      <Tabs label="Fees" tabs={[{ value: "fees", label: "Who owes what", content: <Dues /> }, { value: "plans", label: "Plans", content: <Plans /> }]} />
    </>
  );
}

function Dues() {
  const people = useRegister().data ?? [];
  const [status, setStatus] = useState<"unpaid" | "all">("unpaid");
  const [person, setPerson] = useState("");
  const dues = useDues(status, person);
  return (
    <Section title={status === "unpaid" ? "Unpaid fees" : "All fees"} about={status === "unpaid" ? "The oldest are first." : undefined}>
      <Filters>
        <Pick label="Show" value={status} onChange={(value) => setStatus(value as typeof status)} options={[{ value: "unpaid", label: "Unpaid" }, { value: "all", label: "All fees" }]} />
        <div className="grid min-w-36 gap-1 text-xs max-sm:w-full sm:flex-1">
          <label htmlFor="fees-person" className="text-muted-foreground">Person</label>
          <SearchSelect
            id="fees-person" label="Search by name or number" className={`${BOX} w-full text-sm`} value={person} onChange={(e) => setPerson(e.target.value)}
            options={[{ value: "", label: "Everyone" }, ...people.map((p) => ({ value: p.id, label: `${p.name}, no. ${p.memberNo}` }))]}
          />
        </div>
      </Filters>
      <Pages query={dues} empty={status === "unpaid" ? "Nothing is unpaid." : "No fee was charged yet. Add a plan, then use Charge a fee."}>{(list) => <FeeList fees={list} people />}</Pages>
    </Section>
  );
}

/** For someone who may only see their own fees. */
function MyFees() {
  const [unpaid, all] = [useDues("unpaid"), useDues("all")];
  return (
    <>
      <Section title="You owe">
        <Pages query={unpaid} empty="You have nothing to pay.">
          {(list) => {
            const late = list.filter((d) => d.status === "overdue");
            return (
              <>
                <p className="text-4xl leading-tight font-semibold tracking-tight break-words">{taka(add(list.map((d) => d.outstanding)).toString())}</p>
                <p className="text-muted-foreground text-sm">{late.length > 0 ? <span className="text-destructive">{taka(add(late.map((d) => d.outstanding)).toString())} is overdue. </span> : "Nothing is overdue. "}Pay the club directly. The fee shows as paid once two people in the club confirmed it.</p>
                <FeeList fees={list} />
              </>
            );
          }}
        </Pages>
      </Section>
      <Section title="All your fees">
        <Pages query={all} empty="No fee was charged to you yet. If you expected one, ask the club to link your account to your member record.">
          {(list) => (
            <Table
              head={["Fee", "Due", "Amount", "Paid", "Status"]}
              keys={list.map((d) => d.id)}
              rows={list.map((d) => [
                <span key="fee">{d.planName}<span className="text-muted-foreground block text-xs font-normal">From {formatDay(d.periodStart)}</span></span>,
                formatDay(d.dueOn), taka(d.amount), taka(d.paid), <Badge key="status" variant={DUE_STATUS[d.status].variant}>{DUE_STATUS[d.status].label}</Badge>,
              ])}
            />
          )}
        </Pages>
      </Section>
    </>
  );
}
