"use client";

import { clubEventSchema, clubSummarySchema } from "@cop/contracts";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { Loaded, Pages, Section } from "@/components/app-ui";
import { EventRows } from "@/components/events";
import { useDues } from "@/components/fees";
import { add, Figures } from "@/components/figures";
import { taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Button } from "@/components/ui/button";
import { todayIn } from "@/lib/dates";

/** What this person can see of the club on the overview. */
export function useClubParts() {
  const { organization, can, canAll } = useOrganization();
  const people = organization.features.includes("people");
  const money = people && canAll("club_money.read");
  return { money, own: people && !money && can("club_money.read"), events: organization.features.includes("events") && can("event.read") };
}

export function Club() {
  const { money, own, events } = useClubParts();
  return (
    <>
      {money && <Money />}
      {own && <Own />}
      {events && <NextEvents />}
    </>
  );
}

function More({ path, label }: { path: string; label: string }) {
  const { organization } = useOrganization();
  return <Button asChild size="sm" variant="outline"><Link href={`/organizations/${organization.id}${path}`} prefetch={false}>{label} <ArrowRight aria-hidden /></Link></Button>;
}

function Money() {
  const summary = useOrgQuery("/club-money/summary", clubSummarySchema);
  return (
    <Section title="The club today">
      <Loaded query={summary}>
        {(s) => {
          const received = BigInt(s.fees) + BigInt(s.income);
          return (
            <Figures
              items={[
                { label: "Active members", value: s.activePeople },
                { label: "Fees unpaid", value: taka(s.unpaid), note: s.overdue === "0" ? "Nothing is overdue." : <span className="text-destructive">{taka(s.overdue)} is overdue, from {s.peopleOverdue} {s.peopleOverdue === 1 ? "person" : "people"}.</span> },
                { label: "Came in this year", value: taka(received.toString()), note: `${taka(s.fees)} of it is fees.` },
                { label: "Spent this year", value: taka(s.spending) },
              ]}
            />
          );
        }}
      </Loaded>
      <div className="flex flex-wrap gap-2"><More path="/fees" label="Fees" /><More path="/club-money" label="Club money" /></div>
    </Section>
  );
}

function Own() {
  const dues = useDues("unpaid");
  return (
    <Section title="Your fees" action={<More path="/fees" label="See them" />}>
      <Pages query={dues} empty="You have nothing to pay.">
        {(list) => {
          const late = add(list.filter((d) => d.status === "overdue").map((d) => d.outstanding)).toString();
          return <Figures items={[{ label: "You owe", value: taka(add(list.map((d) => d.outstanding)).toString()), note: late === "0" ? "Nothing is overdue." : <span className="text-destructive">{taka(late)} is overdue.</span> }]} />;
        }}
      </Pages>
    </Section>
  );
}

function NextEvents() {
  const { organization } = useOrganization();
  // From the start of the day, so the address stays the same and what is on today is asked for too.
  const from = new Date(Date.parse(todayIn(organization.timezone)) - 86_400_000).toISOString();
  const events = useOrgQuery(`/events?from=${from}`, z.array(clubEventSchema));
  return (
    <Section title="Next events" action={<More path="/events" label="Calendar" />}>
      <Loaded query={events}>
        {(all) => {
          const next = all.filter((e) => !e.cancelled && Date.parse(e.endsAt) > events.dataUpdatedAt).slice(0, 5);
          return next.length > 0 ? <EventRows events={next} dated /> : <p className="text-muted-foreground text-sm">Nothing is planned yet.</p>;
        }}
      </Loaded>
    </Section>
  );
}
