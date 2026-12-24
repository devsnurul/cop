import { UsersRound } from "../ui/icons";
import { dueSchema, memberSchema, personDetailsSchema, personSchema, shareholderSchema } from "@cop/contracts";
import { useDeferredValue, useState, type ReactNode } from "react";
import { Linking } from "react-native";
import type { UseQueryResult } from "@tanstack/react-query";
import { z } from "zod";
import { formatDay } from "../lib/dates";
import { taka } from "../lib/money";
import { useOrganization, useOrgPages, useOrgQuery } from "../lib/organization";
import { matches } from "../lib/search";
import { useGo, type RouteOf } from "../navigation";
import { SearchBox } from "../ui/inputs";
import { Badge, Button, Card, Choices, Empty, Facts, Initial, List, Loaded, Pages, Row, Screen, Section, TextButton, Txt, WebRow } from "../ui/kit";
import { Figures } from "../ui/money";
import { DueRow } from "../ui/records";

const PERSON = { active: { label: "Active", tone: "success" }, paused: { label: "Paused", tone: "warning" }, left: { label: "Left", tone: "neutral" } } as const;
const HOLDER = { active: { label: "Active", tone: "success" }, pending: { label: "Waiting for approval", tone: "warning" }, rejected: { label: "Not approved", tone: "neutral" } } as const;
const MEMBER = { active: { label: "Active", tone: "success" }, suspended: { label: "Suspended", tone: "destructive" }, ended: { label: "Ended", tone: "neutral" } } as const;

type Part = "register" | "shareholders" | "members";
export function People() {
  const { parts, organization } = useOrganization();
  const options: { value: Part; label: string }[] = [
    ...(parts.register ? [{ value: "register" as const, label: "Member register" }] : []),
    ...(parts.shareholders ? [{ value: "shareholders" as const, label: "Shareholders" }] : []),
    ...(parts.members ? [{ value: "members" as const, label: parts.register ? "Sign-in access" : "Members" }] : []),
  ];
  const [shown, setShown] = useState<Part>(options[0]?.value ?? "register");
  if (options.length === 0) return <MyRecord />;
  return (
    <Screen>
      {options.length > 1 && <Choices label="Show" value={shown} options={options} onChange={setShown} />}
      {shown === "register" ? <Register /> : shown === "shareholders" ? <Shareholders /> : <Members />}
      <List><WebRow title="Add or change people" about="On the website" path={`/organizations/${organization.id}/${shown === "register" ? "people" : shown}`} /></List>
    </Screen>
  );
}

/** A list of up to a thousand people. Drawing them all makes typing slow, so it grows in steps. */
const STEP = 40;
function Searchable<T>({ query, label, text, row, empty }: { query: UseQueryResult<T[]>; label: string; text: (item: T) => string; row: (item: T) => ReactNode; empty: string }) {
  const [search, setSearch] = useState("");
  const [most, setMost] = useState(STEP);
  const wanted = useDeferredValue(search);
  return (
    <Loaded query={query} rows={5} empty={<Empty icon={UsersRound} title={empty} />}>
      {(all) => {
        const found = all.filter((item) => matches(text(item), wanted));
        return (
          <>
            <SearchBox label={label} value={search} onChange={(next) => { setSearch(next); setMost(STEP); }} />
            {found.length === 0 ? <Empty title="Nobody matches">Try another name or number.</Empty> : (
              <Section title={found.length === all.length ? `${all.length} ${all.length === 1 ? "person" : "people"}` : `${found.length} of ${all.length} people`}>
                <List>{found.slice(0, most).map(row)}</List>
                {found.length > most && <Button label={`Show more (${found.length - most} left)`} kind="outline" onPress={() => setMost(most + STEP)} />}
              </Section>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

function Register() {
  const go = useGo();
  return (
    <Searchable
      query={useOrgQuery("/people", z.array(personSchema))} label="Search by name or number" empty="Nobody is in the register yet" text={(p) => `${p.name} ${p.memberNo} ${p.category}`}
      row={(p) => <Row key={p.id} left={<Initial name={p.name} size={40} round />} title={p.name} about={[`No. ${p.memberNo}`, p.category].filter(Boolean).join(", ")} right={p.status !== "active" && <Badge label={PERSON[p.status].label} tone={PERSON[p.status].tone} />} onPress={() => go.navigate("Person", { id: p.id, name: p.name })} />}
    />
  );
}
function Shareholders() {
  return (
    <Searchable
      query={useOrgQuery("/shareholders", z.array(shareholderSchema))} label="Search by name" empty="No shareholders yet" text={(s) => s.legalName}
      row={(s) => <Row key={s.id} left={<Initial name={s.legalName} size={40} round />} title={s.legalName} about={`${s.kind === "person" ? "Person" : "Company or group"}, identity ${s.identityVerified ? "checked" : "not checked"}`} right={s.status !== "active" && <Badge label={HOLDER[s.status].label} tone={HOLDER[s.status].tone} />} />}
    />
  );
}
function Members() {
  return (
    <Searchable
      query={useOrgQuery("/memberships", z.array(memberSchema))} label="Search by name or email" empty="No members yet" text={(m) => `${m.name} ${m.email} ${m.roles.join(" ")}`}
      row={(m) => <Row key={m.id} left={<Initial name={m.name} size={40} round />} title={m.name} about={`${m.roles.join(", ") || "No role"}\n${m.email}`} right={m.status !== "active" && <Badge label={MEMBER[m.status].label} tone={MEMBER[m.status].tone} />} />}
    />
  );
}

/** For someone who may only see their own record. */
function MyRecord() {
  const people = useOrgQuery("/people", z.array(personSchema));
  return (
    <Screen>
      <Loaded query={people} empty={<Empty icon={UsersRound} title="No record is linked to you yet">Ask someone who manages members to link your account.</Empty>}>
        {(list) => list.map((p) => <PersonDetails key={p.id} id={p.id} titled />)}
      </Loaded>
    </Screen>
  );
}

export const Person = ({ route }: RouteOf<"Person">) => <Screen><PersonDetails id={route.params.id} /></Screen>;

function PersonDetails({ id, titled }: { id: string; titled?: boolean }) {
  const { organization, can } = useOrganization();
  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);
  return (
    <Loaded query={useOrgQuery(`/people/${id}`, personDetailsSchema)}>
      {(p) => {
        const noted = p.attended + p.missed;
        const note = (text: string) => text || "Not given";
        return (
          <>
            <Card>
              <Row left={<Initial name={p.name} size={52} round />} title={<Txt size="xl" weight={600} accessibilityRole="header">{p.name}</Txt>} about={`No. ${p.memberNo}`} right={<Badge label={PERSON[p.status].label} tone={PERSON[p.status].tone} />} flush />
              <Figures items={[...(p.outstanding === null ? [] : [{ label: "Fees owed", value: taka(p.outstanding) }]), { label: "Came to events", value: noted === 0 ? "None yet" : `${p.attended} of ${noted}` }]} />
            </Card>
            <Card>
              <Facts
                items={[
                  ["Category", p.category || "None"], ["Joined", formatDay(p.joinedOn)], ...(p.leftOn ? [["Left", formatDay(p.leftOn)] as [string, string]] : []),
                  ...(p.private
                    ? ([
                        ["Phone", p.private.phone ? <TextButton key="phone" label={p.private.phone} about="call" onPress={() => open(`tel:${p.private?.phone.replace(/[^\d+]/g, "")}`)} /> : "Not given"],
                        ["Email", p.private.email ? <TextButton key="email" label={p.private.email} about="write an email" onPress={() => open(`mailto:${p.private?.email}`)} /> : "Not given"],
                        ["Born", p.private.bornOn ? formatDay(p.private.bornOn) : "Not given"], ["Contact", note(p.private.contact)],
                      ] as [string, ReactNode][])
                    : []),
                  ...(p.teams.length > 0 ? [["Teams", p.teams.map((t) => (t.position ? `${t.name} (${t.position})` : t.name)).join(", ")] as [string, string]] : []),
                  ...(p.posts.some((x) => x.current) ? [["Committee", p.posts.filter((x) => x.current).map((x) => x.title).join(", ")] as [string, string]] : []),
                ]}
              />
              {!p.private && <Txt size="sm" color="muted">Phone, email and birth date are shown only to people who manage members.</Txt>}
            </Card>
            {p.outstanding !== null && !titled && <PersonFees id={id} />}
            {can("person.manage") && <List><WebRow title="Change this record" about="On the website" path={`/organizations/${organization.id}/people/${id}`} /></List>}
          </>
        );
      }}
    </Loaded>
  );
}

const PersonFees = ({ id }: { id: string }) => (
  <Section title="Fees"><Pages query={useOrgPages(`/dues?status=all&personId=${id}`, dueSchema)} empty={<Card><Txt color="muted">No fee was charged yet.</Txt></Card>}>{(list) => <List>{list.map((d) => <DueRow key={d.id} due={d} />)}</List>}</Pages></Section>
);
