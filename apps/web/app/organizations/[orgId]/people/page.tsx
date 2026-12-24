"use client";

import type { Person } from "@cop/contracts";
import Link from "next/link";
import { useState } from "react";
import { Empty, Loaded, Section } from "@/components/app-ui";
import { useRegister } from "@/components/fees";
import { choices, Filters, matches, Pick, Search } from "@/components/filters";
import { useOrganization } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table } from "@/components/ui/data";
import { formatDay } from "@/lib/dates";
import { PERSON_STATUS } from "@/lib/person-status";
import { ImportPanel } from "./import";
import { PersonPanel } from "./person-form";

/** A register can have many people, and drawing them all makes typing slow. */
const STEP = 100;

export default function Page() {
  const { organization, can, canAll } = useOrganization();
  const people = useRegister();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [shown, setShown] = useState(STEP);
  const row = (p: Person) => [
    <span key="name">
      <Link href={`/organizations/${organization.id}/people/${p.id}`} prefetch={false} className="font-medium underline-offset-4 hover:underline">{p.name}</Link>
      <span className="text-muted-foreground block text-xs font-normal">No. {p.memberNo}</span>
    </span>,
    p.category || "None",
    formatDay(p.joinedOn),
    <Badge key="status" variant={PERSON_STATUS[p.status].variant}>{PERSON_STATUS[p.status].label}</Badge>,
  ];
  const table = (list: Person[]) => <Table text head={["Name", "Category", "Joined", "Status"]} keys={list.map((p) => p.id)} rows={list.map(row)} />;
  if (!canAll("person.read")) {
    return <Section title="Your record"><Loaded query={people} empty="Your account is not linked to anyone in the member register yet. Ask someone who manages members to link it.">{table}</Loaded></Section>;
  }
  const manage = can("person.manage");
  return (
    <Section title="People" about="These people need no account on this site. A child or a player can be here with only a name.">
      {manage && <div className="flex flex-wrap gap-2"><PersonPanel /><ImportPanel /></div>}
      <Loaded query={people} empty={`Nobody is in the register yet.${manage ? " Add the first person, or import a list from a file." : ""}`}>
        {(list) => {
          const found = list.filter((p) => (!status || p.status === status) && (!category || p.category === category) && matches(`${p.name} ${p.memberNo}`, search));
          return (
            <>
              <Filters>
                <Search label="Search by name or number" value={search} onChange={setSearch} />
                <Pick label="Category" value={category} onChange={setCategory} options={choices("Every category", list.filter((p) => p.category).map((p) => ({ value: p.category, label: p.category })))} />
                <Pick label="Status" value={status} onChange={setStatus} options={[{ value: "", label: "All" }, ...Object.entries(PERSON_STATUS).map(([value, { label }]) => ({ value, label }))]} />
              </Filters>
              <p role="status" className="text-muted-foreground text-sm">{found.length === list.length ? `${list.length} ${list.length === 1 ? "person" : "people"}` : `${found.length} of ${list.length} people`}</p>
              {found.length === 0 ? <Empty>Nobody matches these filters.</Empty> : table(found.slice(0, shown))}
              {found.length > shown && <Button variant="outline" onClick={() => setShown(shown + STEP)}>Show more</Button>}
            </>
          );
        }}
      </Loaded>
    </Section>
  );
}
