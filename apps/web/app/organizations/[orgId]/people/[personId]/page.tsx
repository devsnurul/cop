"use client";

import { personDetailsSchema } from "@cop/contracts";
import Link from "next/link";
import type { z } from "zod";
import { Loaded, Pages, Section } from "@/components/app-ui";
import { FeeList, RecordPayment, useDues } from "@/components/fees";
import { Figures } from "@/components/figures";
import { taka } from "@/components/finance";
import { useItemTitle, useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { formatDay } from "@/lib/dates";
import { useIds } from "@/lib/path";
import { PERSON_STATUS } from "@/lib/person-status";
import { PersonPanel } from "../person-form";

export default function Page() {
  const { itemId: personId } = useIds();
  const person = useOrgQuery(`/people/${personId}`, personDetailsSchema);
  useItemTitle(person.data?.name);
  return <Loaded query={person}>{(data) => <Details person={data} />}</Loaded>;
}

function Details({ person: p }: { person: z.output<typeof personDetailsSchema> }) {
  const { organization, can } = useOrganization();
  const base = `/organizations/${organization.id}`;
  const facts: [string, string][] = [
    ["Member number", p.memberNo],
    ["Category", p.category || "None"],
    ["Joined", formatDay(p.joinedOn)],
    ...(p.leftOn ? [["Left", formatDay(p.leftOn)] as [string, string]] : []),
    ...(p.private
      ? ([
          ["Phone", p.private.phone || "Not given"], ["Email", p.private.email || "Not given"], ["Born", p.private.bornOn ? formatDay(p.private.bornOn) : "Not given"],
          ["Contact person", p.private.contact || "Not given"], ...(p.private.noMessages ? [["Email and SMS", "They don't want messages"]] : []), ["Account on this site", p.private.membershipId ? "Linked. They see their own fees, events and teams." : "None. They don't need one."],
        ] as [string, string][])
      : []),
  ];
  // The API refuses it too: whoever could unlink their own account could then approve their own fees.
  const mine = p.private !== null && p.private.membershipId === organization.myMembershipId;
  const noted = p.attended + p.missed;
  return (
    <>
      <Section title="Details" action={<div className="flex items-center gap-3"><Badge variant={PERSON_STATUS[p.status].variant}>{PERSON_STATUS[p.status].label}</Badge>{can("person.manage") && p.private && !mine && <PersonPanel person={p} />}</div>}>
        <Figures
          items={[
            ...(p.outstanding === null ? [] : [{ label: "Fees owed", value: taka(p.outstanding), note: p.outstanding === "0" && "Nothing is unpaid." }]),
            { label: "Came to events", value: noted === 0 ? "None yet" : `${p.attended} of ${noted}`, note: "Where someone noted who came" },
          ]}
        />
        <dl className="grid gap-x-6 gap-y-2 border-t pt-5 text-sm sm:grid-cols-[auto_1fr]">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words max-sm:pb-1.5">{value}</dd>
            </div>
          ))}
        </dl>
        {mine && can("person.manage") && <p className="text-muted-foreground text-sm">This is your own record. Someone else who manages members must change it.</p>}
        {!p.private && <p className="text-muted-foreground text-sm">Phone, email and birth date are shown only to people who manage members.</p>}
      </Section>
      {p.outstanding !== null && <Fees person={p} owes={p.outstanding !== "0"} />}
      <Section title="Teams">
        {p.teams.length === 0 && <p className="text-muted-foreground text-sm">In no team.</p>}
        <ul className="divide-y">
          {p.teams.map((t) => (
            <li key={t.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
              {can("team.read") ? <Link href={`${base}/teams/${t.id}`} prefetch={false} className="font-medium underline-offset-4 hover:underline">{t.name}</Link> : <span className="font-medium">{t.name}</span>}
              <span className="text-muted-foreground text-sm">{t.position}</span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Committee posts">
        {p.posts.length === 0 && <p className="text-muted-foreground text-sm">No post, now or before.</p>}
        <ul className="divide-y">
          {p.posts.map((post) => (
            <li key={post.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
              <span><span className="font-medium">{post.title}</span><span className="text-muted-foreground block text-sm">From {formatDay(post.startsOn)}{post.endsOn && ` to ${formatDay(post.endsOn)}`}</span></span>
              <Badge variant={post.current ? "success" : "outline"}>{post.current ? "Now" : "Not now"}</Badge>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function Fees({ person, owes }: { person: { id: string; name: string }; owes: boolean }) {
  const { can } = useOrganization();
  const dues = useDues("all", person.id);
  return (
    <Section title="Fees" action={owes && can("club_money.create") ? <RecordPayment person={person} variant="default" /> : undefined}>
      <Pages query={dues} empty="No fee was charged yet.">{(list) => <FeeList fees={list} />}</Pages>
    </Section>
  );
}
