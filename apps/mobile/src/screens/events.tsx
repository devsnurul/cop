import { CalendarDays } from "../ui/icons";
import { clubEventDetailsSchema, clubEventSchema, doneSchema, personSchema, type ClubEvent, type REPLIES } from "@cop/contracts";
import { useState } from "react";
import { View } from "react-native";
import { z } from "zod";
import { addDays, dayIn, dayName, formatDay, formatWeekday, monthTitle, todayIn } from "../lib/dates";
import { useOrganization, useOrgQuery } from "../lib/organization";
import { useChange } from "../lib/session";
import type { RouteOf } from "../navigation";
import { Badge, Button, Card, Choices, Empty, Facts, Failure, List, Loaded, Money, Row, Screen, Section, Txt, useAction, WebRow } from "../ui/kit";
import { DayTile, EVENT_KIND, EventRow, eventTime, outcome, PLACE, REPLY } from "../ui/records";
import { useToast } from "../ui/toast";
import { dayStart } from "./home";

export function Events() {
  const { organization, can } = useOrganization();
  const [shown, setShown] = useState<"next" | "past">("next");
  const today = todayIn(organization.timezone);
  const from = dayStart(shown === "next" ? today : addDays(today, -90));
  const events = useOrgQuery(`/events?from=${from}${shown === "past" ? `&to=${new Date(Date.parse(today) + 86_400_000).toISOString()}` : ""}`, z.array(clubEventSchema));
  return (
    <Screen>
      <Choices label="Show" value={shown} onChange={setShown} options={[{ value: "next", label: "Coming up" }, { value: "past", label: "Last 90 days" }]} />
      <Loaded query={events}>
        {(all) => {
          const list = all.filter((e) => Date.parse(e.endsAt) > events.dataUpdatedAt === (shown === "next"));
          if (shown === "past") list.reverse();
          if (list.length === 0) return <Empty icon={CalendarDays} title={shown === "next" ? "Nothing is planned yet" : "Nothing in the last 90 days"} />;
          return (
            <>
              {byMonth(list, organization.timezone).map(([month, items]) => (
                <Section key={month} title={month}><List>{items.map((e) => <EventRow key={e.id} event={e} today={today} />)}</List></Section>
              ))}
              {/* The API gives at most this many at once, the oldest first. */}
              {all.length === 200 && <Txt size="sm" color="muted" center>There are more on the website.</Txt>}
            </>
          );
        }}
      </Loaded>
      <List><WebRow title={can("event.manage") ? "Add an event, or note who came" : "Calendar on the website"} {...(can("event.manage") ? { about: "On the website" } : {})} path={`/organizations/${organization.id}/events`} /></List>
    </Screen>
  );
}
function byMonth(events: ClubEvent[], timezone: string) {
  const months = new Map<string, ClubEvent[]>();
  for (const e of events) {
    const month = monthTitle(dayIn(e.startsAt, timezone));
    months.set(month, [...(months.get(month) ?? []), e]);
  }
  return [...months];
}

type Details = z.output<typeof clubEventDetailsSchema>;
export function Event({ route }: RouteOf<"Event">) {
  const event = useOrgQuery(`/events/${route.params.id}`, clubEventDetailsSchema);
  return <Screen><Loaded query={event}>{(e) => <EventDetails event={e} loadedAt={event.dataUpdatedAt} />}</Loaded></Screen>;
}

function EventDetails({ event: e, loadedAt }: { event: Details; loadedAt: number }) {
  const { organization, can } = useOrganization();
  const { timezone } = organization;
  const [day, today, result] = [dayIn(e.startsAt, timezone), todayIn(timezone), outcome(e.match)];
  const [all, setAll] = useState(false);
  const near = dayName(day, today);
  return (
    <>
      <View style={{ flexDirection: "row", gap: 16, alignItems: "center" }}>
        <DayTile day={day} today={day === today} />
        <View style={{ flex: 1, gap: 4 }}>
          <Txt accessibilityRole="header" size="2xl" weight={600}>{e.title}</Txt>
          {e.cancelled && <Badge label="Cancelled" tone="destructive" />}
        </View>
      </View>
      {result && <Card style={{ flexDirection: "row", alignItems: "center", gap: 14 }}><Money size="hero" maxFontSizeMultiplier={1.3}>{result.score}</Money><Badge label={result.label} tone={result.tone} /></Card>}
      {!e.cancelled && Date.parse(e.endsAt) > loadedAt && <MyReply event={e} />}
      <Card>
        <Facts
          items={[
            ["When", `${["Today", "Tomorrow", "Yesterday"].includes(near) ? `${near}, ${formatDay(day)}` : `${formatWeekday(day)} ${day.slice(0, 4)}`}\n${eventTime(e, timezone)}`],
            ["Kind", EVENT_KIND[e.kind]],
            ...(e.match ? [["Against", `${e.match.opponent} (${PLACE[e.match.place].toLowerCase()})`] as [string, string]] : []),
            ...(e.match?.competition ? [["Competition", e.match.competition] as [string, string]] : []),
            ["For", e.teamName ?? "Everyone"],
            ...(e.location ? [["Place", e.location] as [string, string]] : []),
          ]}
        />
        {e.description !== "" && <Txt>{e.description}</Txt>}
        {!!e.match?.note && <Txt>{e.match.note}</Txt>}
      </Card>
      <Section title="Replies">
        <Card style={{ gap: 6 }}>
          <Txt>{e.yes + e.no + e.maybe === 0 ? "Nobody has replied yet." : `${e.yes} going, ${e.maybe} maybe, ${e.no} not going.`}</Txt>
          {e.attended > 0 && <Txt color="muted">{e.attended} came.</Txt>}
        </Card>
        {e.people.length > 0 && (
          <>
            <List>{e.people.slice(0, all ? undefined : 10).map((p) => <Row key={p.personId} title={p.name} about={`No. ${p.memberNo}`} right={p.attended !== null ? <Badge label={p.attended ? "Came" : "Did not come"} tone={p.attended ? "success" : "neutral"} /> : p.reply && <Badge label={REPLY[p.reply].label} tone={REPLY[p.reply].tone} />} />)}</List>
            {e.people.length > 10 && !all && <Button label={`See all ${e.people.length}`} kind="outline" onPress={() => setAll(true)} />}
          </>
        )}
      </Section>
      {can("event.manage") && <List><WebRow title="Change it, or note who came" about="On the website" path={`/organizations/${organization.id}/events/${e.id}`} /></List>}
    </>
  );
}

function MyReply({ event: e }: { event: Details }) {
  const { organization, can } = useOrganization();
  const change = useChange();
  const toast = useToast();
  const people = useOrgQuery("/people", z.array(personSchema), can("person.read"));
  // Without the private part it is not known who is linked. Then the API says so.
  const unlinked = people.data?.every((p) => p.private !== null && p.private.membershipId !== organization.myMembershipId) ?? false;
  const [sent, setSent] = useState<(typeof REPLIES)[number] | null>(null);
  const reply = useAction(async (answer: (typeof REPLIES)[number]) => {
    setSent(answer);
    try {
      await change("POST", `/organizations/${organization.id}/events/${e.id}/reply`, doneSchema, { reply: answer });
      toast(`Saved: ${REPLY[answer].label.toLowerCase()}.`);
    } catch (error) {
      setSent(null);
      throw error;
    }
  });
  const chosen = sent ?? e.myReply;
  return (
    <Section title="Are you coming?">
      {unlinked ? <Card><Txt color="muted">Your account is not linked to a person in the member register, so you can&apos;t reply yet. Someone who keeps the register can link it.</Txt></Card> : (
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["yes", "maybe", "no"] as const).map((r) => <Button key={r} label={REPLY[r].label} kind={chosen === r ? "primary" : "outline"} selected={chosen === r} disabled={reply.busy && chosen !== r} style={{ flex: 1, paddingHorizontal: 6 }} onPress={() => reply.start(r)} />)}
        </View>
      )}
      <Failure error={reply.error} />
    </Section>
  );
}
