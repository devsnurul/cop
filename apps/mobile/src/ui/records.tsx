import type { ApprovalRequest, ClubEvent, Due, NotificationKind } from "@cop/contracts";
import { View } from "react-native";
import { clockIn, dayIn, formatClock, formatDay, hereDay, monthShort } from "../lib/dates";
import { NAMES, STATUS } from "../lib/describe";
import { taka } from "../lib/money";
import { useOrganization } from "../lib/organization";
import { useMe } from "../lib/session";
import { useGo } from "../navigation";
import { Badge, Meter, Money, Row, Txt } from "./kit";
import { useTheme } from "./theme";

export function ApprovalRow({ request: r }: { request: ApprovalRequest }) {
  const go = useGo();
  const mine = useMe().data?.id === r.createdBy;
  return (
    <Row
      title={NAMES[r.operation]} about={`${mine ? "You asked" : r.createdByName}, ${hereDay(r.createdAt)}`}
      right={r.amount !== null && <Money>{taka(r.amount)}</Money>}
      below={(r.overdue || r.status !== "pending" || mine) && (
        <View style={{ flexDirection: "row", gap: 6, paddingTop: 4 }}>
          {r.overdue && <Badge label="Overdue" tone="destructive" />}
          {r.status !== "pending" ? <Badge label={STATUS[r.status]} tone={r.status === "approved" ? "success" : r.status === "rejected" ? "destructive" : "neutral"} /> : mine && <Badge label="Waiting for others" tone="warning" />}
        </View>
      )}
      onPress={() => go.navigate("Approval", { id: r.id, status: r.status })}
    />
  );
}

export const EVENT_KIND: Record<ClubEvent["kind"], string> = { practice: "Practice", match: "Match", meeting: "Meeting", social: "Social event", other: "Other" };
export const REPLY = { yes: { label: "Going", tone: "success" }, maybe: { label: "Maybe", tone: "warning" }, no: { label: "Not going", tone: "neutral" } } as const;
export const PLACE = { home: "Home", away: "Away", neutral: "Neutral ground" } as const;
/** Null until the score is written down. */
export function outcome(match: ClubEvent["match"]) {
  if (!match || match.ourScore === null || match.theirScore === null) return null;
  const { ourScore: ours, theirScore: theirs } = match;
  const result = ours > theirs ? ({ label: "Won", tone: "success" } as const) : ours < theirs ? ({ label: "Lost", tone: "destructive" } as const) : ({ label: "Draw", tone: "neutral" } as const);
  return { ...result, score: `${ours}–${theirs}` };
}

/** Month and day, like a page of a calendar. */
export function DayTile({ day, today }: { day: string; today?: boolean }) {
  const { colors } = useTheme();
  return (
    <View aria-hidden style={{ width: 50, borderRadius: 13, paddingVertical: 6, alignItems: "center", backgroundColor: today ? colors.primary : colors.secondary }}>
      <Txt maxFontSizeMultiplier={1.2} weight={600} color={today ? "onPrimary" : "onSecondary"} style={{ fontSize: 11.5, lineHeight: 15, letterSpacing: 0.5 }}>{monthShort(day)}</Txt>
      <Txt maxFontSizeMultiplier={1.2} weight={600} color={today ? "onPrimary" : "onSecondary"} style={{ fontSize: 21, lineHeight: 25, fontVariant: ["tabular-nums"] }}>{Number(day.slice(8))}</Txt>
    </View>
  );
}

export function EventRow({ event: e, today }: { event: ClubEvent; today: string }) {
  const { organization } = useOrganization();
  const go = useGo();
  const day = dayIn(e.startsAt, organization.timezone);
  const result = outcome(e.match);
  const about = [formatClock(e.startsAt, organization.timezone), e.match ? `against ${e.match.opponent}` : EVENT_KIND[e.kind], e.location].filter(Boolean).join(", ");
  return (
    <Row
      left={<DayTile day={day} today={day === today} />} label={`${e.title}, ${formatDay(day)}, ${about}${e.cancelled ? ", cancelled" : e.myReply ? `, you: ${REPLY[e.myReply].label}` : ""}`}
      title={<Txt weight={500} style={e.cancelled && { textDecorationLine: "line-through" }}>{e.title}</Txt>} about={about}
      below={(e.cancelled || result || e.myReply) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 4 }}>
          {e.cancelled ? <Badge label="Cancelled" tone="destructive" /> : result ? <Badge label={`${result.label} ${result.score}`} tone={result.tone} /> : e.myReply && <Badge label={REPLY[e.myReply].label} tone={REPLY[e.myReply].tone} />}
        </View>
      )}
      onPress={() => go.navigate("Event", { id: e.id })}
    />
  );
}
/** The end of an event in words, with the date when it is another day. */
export function eventTime(e: ClubEvent, timezone: string) {
  const [start, end] = [clockIn(e.startsAt, timezone), clockIn(e.endsAt, timezone)];
  return `${formatClock(e.startsAt, timezone)} to ${end.day === start.day ? "" : `${formatDay(end.day)}, `}${formatClock(e.endsAt, timezone)}`;
}

export const DUE_STATUS = { paid: { label: "Paid", tone: "success" }, open: { label: "To pay", tone: "warning" }, overdue: { label: "Overdue", tone: "destructive" }, waived: { label: "Waived", tone: "neutral" } } as const;
/** `people` puts the person first, for a list with fees of several people. */
export function DueRow({ due: d, people }: { due: Due; people?: boolean }) {
  const unpaid = d.outstanding !== "0";
  return (
    <Row
      title={people ? d.personName : d.planName}
      about={people ? `No. ${d.memberNo}, ${d.planName}` : `From ${formatDay(d.periodStart)}`}
      right={
        <View style={{ alignItems: "flex-end", gap: 4 }}>
          <Money accessibilityLabel={`${unpaid ? "Still to pay" : "Fee"}: ${taka(unpaid ? d.outstanding : d.amount)}`}>{taka(unpaid ? d.outstanding : d.amount)}</Money>
          <View style={{ flexDirection: "row" }}><Badge label={DUE_STATUS[d.status].label} tone={DUE_STATUS[d.status].tone} /></View>
        </View>
      }
      below={
        <View style={{ gap: 6 }}>
          <Txt size="sm" color="muted">Due {formatDay(d.dueOn)}</Txt>
          {unpaid && (d.paid !== "0" || d.waived !== "0") && (
            <>
              <Meter part={d.paid} whole={d.amount} />
              <Txt size="sm" color="muted">{taka(d.paid)} paid{d.waived !== "0" && `, ${taka(d.waived)} waived`} of {taka(d.amount)}</Txt>
            </>
          )}
          {unpaid && d.waiting !== "0" && <Txt size="sm" weight={500}>{taka(d.waiting)} waiting for approval</Txt>}
        </View>
      }
    />
  );
}

export const NOTIFICATION_NAMES: Record<NotificationKind, string> = {
  approval_needed: "Something waits for my approval", request_decided: "My request was approved or rejected", capital_call: "I am asked to pay an amount", money: "My money, units or shares changed", announcement: "Announcements",
};
