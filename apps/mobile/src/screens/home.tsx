import { Bell, ChevronsUpDown, CircleCheckBig } from "../ui/icons";
import { announcementListSchema, approvalListSchema, clubEventSchema, clubSummarySchema, dueSchema, fundSchema, notificationListSchema } from "@cop/contracts";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { z } from "zod";
import { formatDay, formatMoment, todayIn } from "../lib/dates";
import { openCommitments } from "../lib/holdings";
import { add, taka } from "../lib/money";
import { useOrgAll, useOrganization, useOrganizations, useOrgQuery } from "../lib/organization";
import { useApiQuery, useMe } from "../lib/session";
import { useGo } from "../navigation";
import { StageLight } from "../ui/brand";
import { Owned, OpenCommitments, useCommitments, useMyShareholders, useStatement } from "../ui/holdings";
import { Card, IconButton, Initial, List, Loaded, Loading, Screen, Section, TextButton, Txt } from "../ui/kit";
import { BigAmount } from "../ui/money";
import { ApprovalRow, EventRow } from "../ui/records";
import { useTheme } from "../ui/theme";
import { KIND } from "./organizations";

export function Home() {
  const { parts } = useOrganization();
  return (
    <Screen top={<Stage />}>
      <Waiting />
      {parts.commitments && <ToPay />}
      {parts.events && <NextEvents />}
      <Announcements />
    </Screen>
  );
}

/** Which organization this is, and the one amount that matters most to this person. */
function Stage() {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ marginBottom: 22 }}>
      <StageLight />
      <View style={{ paddingTop: insets.top + 8, paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right, paddingBottom: 6, width: "100%", maxWidth: 640, alignSelf: "center", gap: 26 }}>
        <TopBar />
        <Mine />
      </View>
    </View>
  );
}

export function TopBar() {
  const { chosen } = useOrganizations();
  const { colors } = useTheme();
  const go = useGo();
  const me = useMe().data;
  const unread = useApiQuery("/notifications", notificationListSchema).data?.unread ?? 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${chosen?.name ?? "Organizations"}. Change organization`} onPress={() => go.navigate("Organizations")} style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", gap: 11, minHeight: 50, opacity: pressed ? 0.7 : 1 })}>
        {chosen && (
          <>
            <View style={{ borderRadius: 13, borderWidth: 1, borderColor: colors.stageLine }}><Initial name={chosen.name} size={42} /></View>
            <View style={{ flexShrink: 1 }}>
              <Txt weight={600} numberOfLines={1}>{chosen.name}</Txt>
              <Txt size="xs" color="stageMuted" numberOfLines={1}>{KIND[chosen.kind]}</Txt>
            </View>
          </>
        )}
        <ChevronsUpDown size={17} color={colors.stageMuted} />
      </Pressable>
      <IconButton icon={Bell} label={unread > 0 ? `Notifications, ${unread} new` : "Notifications"} dot={unread > 0} onPress={() => go.navigate("Notifications")} />
      <Pressable accessibilityRole="button" accessibilityLabel="My account" onPress={() => go.navigate("Account")} style={({ pressed }) => ({ width: 46, height: 46, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}>
        <View style={{ borderRadius: 19, borderWidth: 1, borderColor: colors.stageLine }}><Initial name={me?.name ?? " "} size={36} round /></View>
      </Pressable>
    </View>
  );
}

function Mine() {
  const { parts } = useOrganization();
  const holders = useMyShareholders();
  if (parts.holdings && holders.isPending && !holders.error) return <Loading rows={1} />;
  if (holders.mine.length > 0) return <>{holders.mine.map((s) => <MyShare key={s.id} id={s.id} named={holders.mine.length > 1} />)}</>;
  if (parts.ownFees) return <MyFees />;
  if (parts.allFees) return <ClubMoney />;
  if (parts.funds) return <AllFunds />;
  return <Txt color="stageMuted">You are a member here. What you can see and do depends on the role someone gives you.</Txt>;
}

function MyShare({ id, named }: { id: string; named: boolean }) {
  return <Loaded query={useStatement(id)} rows={1}>{(s) => <Owned statement={s} named={named} />}</Loaded>;
}

function MyFees() {
  const { organization } = useOrganization();
  const go = useGo();
  const dues = useOrgAll("/dues?status=unpaid", dueSchema);
  return (
    <Loaded query={dues} rows={1}>
      {(list) => {
        const late = add(list.filter((d) => d.status === "overdue").map((d) => d.outstanding));
        const next = list.find((d) => d.dueOn >= todayIn(organization.timezone));
        return (
          <BigAmount label="You owe in fees" amount={add(list.map((d) => d.outstanding))}>
            <Txt color={late > 0n ? "destructive" : "stageMuted"} weight={late > 0n ? 600 : 400}>{late > 0n ? `${taka(late)} is overdue.` : next ? `Nothing is overdue. Next: ${next.planName}, due ${formatDay(next.dueOn)}.` : "You have nothing to pay."}</Txt>
            {list.length > 0 && <View style={{ paddingTop: 10 }}><TextButton label="See my fees" onPress={() => go.navigate("Main", { screen: "Money" })} /></View>}
          </BigAmount>
        );
      }}
    </Loaded>
  );
}

function ClubMoney() {
  const go = useGo();
  return (
    <Loaded query={useOrgQuery("/club-money/summary", clubSummarySchema)} rows={1}>
      {(s) => (
        <BigAmount label="Fees unpaid" amount={s.unpaid}>
          <Txt color={s.peopleOverdue > 0 ? "destructive" : "stageMuted"} weight={s.peopleOverdue > 0 ? 600 : 400}>{s.peopleOverdue > 0 ? `${taka(s.overdue)} is overdue, from ${s.peopleOverdue} ${s.peopleOverdue === 1 ? "person" : "people"}.` : "Nobody is late."}</Txt>
          <Txt color="stageMuted">{s.activePeople} active {s.activePeople === 1 ? "member" : "members"}. {taka(add([s.fees, s.income]))} came in this year.</Txt>
          <View style={{ paddingTop: 10 }}><TextButton label="See who owes what" onPress={() => go.navigate("Main", { screen: "Money" })} /></View>
        </BigAmount>
      )}
    </Loaded>
  );
}

function AllFunds() {
  return (
    <Loaded query={useOrgQuery("/funds", z.array(fundSchema))} rows={1}>
      {(funds) => <BigAmount label="Funds, worth together" amount={add(funds.map((f) => f.netAssets))}><Txt color="stageMuted">{taka(add(funds.map((f) => f.cash)))} of it is cash.</Txt></BigAmount>}
    </Loaded>
  );
}

function Waiting() {
  const list = useOrgQuery("/approvals?status=pending", approvalListSchema);
  const me = useMe().data?.id;
  const go = useGo();
  // What I can decide comes first. My own requests wait for someone else.
  const sorted = [...(list.data ?? [])].sort((a, b) => Number(a.createdBy === me) - Number(b.createdBy === me));
  const forMe = sorted.filter((r) => r.createdBy !== me).length;
  return (
    <Section title={forMe > 0 ? "Waits for you" : "Approvals"} action={sorted.length > 3 && <TextButton label={`See all ${sorted.length}`} about="approvals" onPress={() => go.navigate("Main", { screen: "Approvals" })} />}>
      <Loaded query={list} rows={2} empty={<Quiet done text="Nothing waits for a decision." />}>
        {() => <List>{sorted.slice(0, 3).map((r) => <ApprovalRow key={r.id} request={r} />)}</List>}
      </Loaded>
    </Section>
  );
}
const Quiet = ({ done, text }: { done?: boolean; text: string }) => {
  const { colors } = useTheme();
  return <Card style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16 }}>{done && <CircleCheckBig size={20} color={colors.success} />}<Txt color="muted" style={{ flex: 1 }}>{text}</Txt></Card>;
};

/** What I still have to pay in. */
function ToPay() {
  const { mine } = useMyShareholders();
  const all = useCommitments().data ?? [];
  const open = mine.flatMap((s) => openCommitments(all, s.id));
  if (open.length === 0) return null;
  return <Section title="You still have to pay"><OpenCommitments list={open} /></Section>;
}

function NextEvents() {
  const { organization } = useOrganization();
  const today = todayIn(organization.timezone);
  const go = useGo();
  const events = useOrgQuery(`/events?from=${dayStart(today)}`, z.array(clubEventSchema));
  return (
    <Section title="Next events" action={<TextButton label="See all" about="events" onPress={() => go.navigate("Main", { screen: "Events" })} />}>
      <Loaded query={events} rows={2}>
        {(all) => {
          const next = all.filter((e) => !e.cancelled && Date.parse(e.endsAt) > events.dataUpdatedAt).slice(0, 3);
          return next.length > 0 ? <List>{next.map((e) => <EventRow key={e.id} event={e} today={today} />)}</List> : <Quiet text="Nothing is planned yet." />;
        }}
      </Loaded>
    </Section>
  );
}
/** A day before, so the address stays the same all day and what is on now is there too. */
export const dayStart = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString();

function Announcements() {
  const { data } = useOrgQuery("/announcements", announcementListSchema);
  const [open, setOpen] = useState(false);
  if (!data || data.length === 0) return null;
  return (
    <Section title="Announcements" action={data.length > 2 && <TextButton label={open ? "Show fewer" : `See all ${data.length}`} about="announcements" onPress={() => setOpen(!open)} />}>
      {data.slice(0, open ? undefined : 2).map((a) => (
        <Card key={a.id} style={{ gap: 6 }}>
          <Txt weight={600} accessibilityRole="header">{a.title}</Txt>
          <Txt>{a.body}</Txt>
          <Txt size="sm" color="muted">{a.authorName}, {formatMoment(a.at)}</Txt>
        </Card>
      ))}
    </Section>
  );
}
