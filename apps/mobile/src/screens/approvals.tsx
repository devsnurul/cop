import { Check, CircleCheckBig, X } from "../ui/icons";
import { approvalListSchema, decisionResultSchema, decisionSchema, delegationSchema, distributionSchema, doneSchema, dueSchema, roleSchema, type ApprovalRequest, type Role } from "@cop/contracts";
import { useState } from "react";
import { View } from "react-native";
import { z } from "zod";
import { codeOf } from "../lib/api";
import { formatDay, formatMoment } from "../lib/dates";
import { describe, NAMES, STATUS } from "../lib/describe";
import { add, isWholeSplit, otherMoney, taka } from "../lib/money";
import { useOrgAll, useOrganization, useOrgQuery } from "../lib/organization";
import { useChange, useMe } from "../lib/session";
import { useGo, type RouteOf } from "../navigation";
import { PickField } from "../ui/inputs";
import { Badge, Button, Card, Choices, Empty, Facts, Failure, Field, List, Loaded, Money, Notice, Row, Screen, Section, Sheet, Txt, useAction, WebRow } from "../ui/kit";
import { ApprovalRow } from "../ui/records";
import { useTheme } from "../ui/theme";
import { useToast } from "../ui/toast";

type Status = ApprovalRequest["status"];
const FILTERS = (Object.entries(STATUS) as [Status, string][]).map(([value, label]) => ({ value, label }));

export function Approvals() {
  const { organization } = useOrganization();
  const [status, setStatus] = useState<Status>("pending");
  const list = useOrgQuery(`/approvals?status=${status}`, approvalListSchema);
  return (
    <Screen>
      <Choices label="Show" value={status} options={FILTERS} onChange={setStatus} />
      <Loaded query={list} empty={status === "pending" ? <Empty icon={CircleCheckBig} title="Nothing is waiting">New requests appear here, and in your notifications.</Empty> : <Empty title="Nothing here">No request has this state.</Empty>}>
        {(all) => (
          <>
            <List>{all.map((r) => <ApprovalRow key={r.id} request={r} />)}</List>
            {/* The API gives at most this many. */}
            {all.length === 100 && <Txt size="sm" color="muted" center>These are {status === "pending" ? "the 100 oldest" : "the 100 newest"}.</Txt>}
          </>
        )}
      </Loaded>
      <List><WebRow title="Approval rules and delegation" about="On the website" path={`/organizations/${organization.id}/approvals`} /></List>
    </Screen>
  );
}

export function Approval({ route }: RouteOf<"Approval">) {
  const { id, status } = route.params;
  const list = useOrgQuery(`/approvals?status=${status}`, approvalListSchema);
  const found = list.data?.find((r) => r.id === id);
  // Kept, so the page does not go empty while the list loads again after a decision.
  const [last, setLast] = useState(found);
  if (found && found !== last) setLast(found);
  const request = found ?? last;
  if (!request) return <Screen><Loaded query={list}>{() => <Empty title="This request is closed">Someone decided it, or it was withdrawn.</Empty>}</Loaded></Screen>;
  return <Request request={request} closed={list.isSuccess && !found} />;
}

function Request({ request: r, closed }: { request: ApprovalRequest; closed: boolean }) {
  const { can, organization } = useOrganization();
  const roles = useOrgQuery("/permissions/roles", z.array(roleSchema), can("role.read")).data ?? [];
  const waiting = r.status === "pending" && !closed;
  return (
    <Screen footer={waiting && <Decide request={r} />}>
      <View style={{ gap: 8 }}>
        <Txt accessibilityRole="header" size="2xl" weight={600}>{NAMES[r.operation]}</Txt>
        {r.amount !== null && <Money size="hero" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3} style={{ fontSize: 36, lineHeight: 44, letterSpacing: -1 }}>{taka(r.amount)}</Money>}
        <View style={{ flexDirection: "row", gap: 6 }}>
          {r.overdue && <Badge label="Overdue" tone="destructive" />}
          {r.status !== "pending" && <Badge label={STATUS[r.status]} tone={r.status === "approved" ? "success" : r.status === "rejected" ? "destructive" : "neutral"} />}
        </View>
      </View>
      {closed && <Notice>This request is not waiting any more. Someone decided it, or it was withdrawn.</Notice>}
      {waiting && (r.operation === "due_payment" || r.operation === "due_waiver") && can("club_money.read") && <OtherMoney payload={r.payload} />}
      <Card>
        <Txt>{describe(r, roles)}</Txt>
        <Facts items={[["Asked by", r.createdByName], ["When", formatMoment(r.createdAt)], ["In", organization.name]]} />
      </Card>
      {r.operation === "distribution" && <WhoGetsWhat payload={r.payload} />}
      <Progress request={r} roles={roles} />
    </Screen>
  );
}

/** Amounts can be entered by hand, so whoever approves must see each one. */
function WhoGetsWhat({ payload }: { payload: ApprovalRequest["payload"] }) {
  const { organization } = useOrganization();
  const all = useOrgQuery("/distributions", z.array(distributionSchema));
  const split = all.data?.find((d) => d.id === payload.distributionId);
  const hidden = (
    <>
      <Notice tone="destructive">You can&apos;t see every amount here. Ask someone who manages access to let you see them before you decide.</Notice>
      <List><WebRow title="Profit sharing" path={`/organizations/${organization.id}/distributions`} /></List>
    </>
  );
  return (
    <Section title="Who gets what">
      {codeOf(all.error) === "NOT_ALLOWED" ? hidden : (
        <Loaded query={all} empty={hidden}>
          {() => (split && isWholeSplit(split.lines, payload) ? (
            <List>
              {split.lines.map((l) => <Row key={l.shareholderId} title={l.legalName} about={l.withholding !== "0" && `${taka(l.withholding)} is kept for tax. They get ${taka(l.net)}.`} right={<Money>{taka(l.gross)}</Money>} />)}
              <Row title={<Txt weight={600}>Together</Txt>} right={<Money>{taka(add(split.lines.map((l) => l.gross)))}</Money>} />
            </List>
          ) : hidden)}
        </Loaded>
      )}
    </Section>
  );
}

/** The person who recorded a payment was warned on the website. The one who approves it should see the same. */
function OtherMoney({ payload }: { payload: ApprovalRequest["payload"] }) {
  const query = useOrgAll(`/dues?status=all&personId=${encodeURIComponent(String(payload.personId))}`, dueSchema, typeof payload.personId === "string");
  const fees = query.data ?? [];
  const lines = (payload.lines ?? [{ dueId: payload.dueId, amount: payload.outstanding }]) as { dueId: string; amount: string }[];
  const found = otherMoney(lines, fees);
  if (query.isPending) return <Txt size="sm" color="muted">Checking whether this was entered twice…</Txt>;
  if (query.isError) return <><Notice tone="destructive">We could not check whether this was entered twice. Try again before you decide.</Notice><Button label="Try again" kind="outline" onPress={() => void query.refetch()} /></>;
  if (found.length === 0) return null;
  return (
    <Notice tone="destructive">
      <Txt size="sm" weight={600} color="destructive">Check that this was not entered twice.</Txt>
      {found.map((o) => {
        const fee = fees.find((f) => f.id === o.dueId);
        const parts = [o.paid !== "0" && `${taka(o.paid)} is already paid`, o.waiting !== "0" && `${taka(o.waiting)} more waits in another request`].filter(Boolean);
        return <Txt key={o.dueId} size="sm" color="destructive">{fee && `${fee.planName} from ${formatDay(fee.periodStart)}: `}{parts.join(", and ")}.</Txt>;
      })}
    </Notice>
  );
}

function Progress({ request: r, roles }: { request: ApprovalRequest; roles: Role[] }) {
  const { colors } = useTheme();
  return (
    <Section title="Who agreed">
      <Card>
        {r.steps.map((step, i) => {
          const agreed = r.decisions.filter((d) => d.step === i && d.decision === "approve").length;
          const done = agreed >= step.requiredCount;
          const role = roles.find((x) => x.id === step.roleId)?.name;
          return (
            <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: done ? 0 : 1.5, borderColor: colors.input, backgroundColor: done ? colors.primary : "transparent" }}>
                {done ? <Check size={17} color={colors.onPrimary} /> : <Txt size="xs" weight={600} color="muted" maxFontSizeMultiplier={1.2}>{i + 1}</Txt>}
              </View>
              <Txt style={{ flex: 1 }}>{agreed} of {step.requiredCount} agreed{role && `, ${role}`}</Txt>
            </View>
          );
        })}
        {r.decisions.map((d) => (
          <View key={d.at + d.actorName} style={{ borderTopWidth: 1, borderColor: colors.border, paddingTop: 12, gap: 2 }}>
            <Txt weight={500}>{d.decision === "approve" ? "Approved" : "Rejected"} by {d.actorName}{d.authorityName !== d.actorName && ` for ${d.authorityName}`}</Txt>
            <Txt size="sm" color="muted">{formatMoment(d.at)}{d.reason && `. ${d.reason}`}</Txt>
          </View>
        ))}
      </Card>
    </Section>
  );
}

/** The creator can only withdraw. Everyone else can decide, if the API agrees. */
function Decide({ request: r }: { request: ApprovalRequest }) {
  const me = useMe().data;
  const [asking, setAsking] = useState<"approve" | "reject" | "withdraw" | null>(null);
  if (!me) return null;
  return (
    <>
      {r.createdBy === me.id ? (
        <View style={{ gap: 10 }}>
          <Txt size="sm" color="muted" center>You asked for this, so someone else must decide.</Txt>
          <Button label="Withdraw my request" kind="outline" onPress={() => setAsking("withdraw")} />
        </View>
      ) : (
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Button label="Reject" kind="outline" icon={X} style={{ flex: 1 }} onPress={() => setAsking("reject")} />
          <Button label="Approve" icon={Check} style={{ flex: 1 }} onPress={() => setAsking("approve")} />
        </View>
      )}
      {asking && <Confirm request={r} act={asking} close={() => setAsking(null)} />}
    </>
  );
}

function Confirm({ request: r, act, close }: { request: ApprovalRequest; act: "approve" | "reject" | "withdraw"; close: () => void }) {
  const { organization } = useOrganization();
  const change = useChange();
  const go = useGo();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [as, setAs] = useState("");
  const [tried, setTried] = useState(false);
  const delegations = useOrgQuery("/approvals/delegations", z.array(delegationSchema)).data ?? [];
  const forOthers = delegations.filter((d) => d.fromMembershipId !== organization.myMembershipId && (d.operation === null || d.operation === r.operation));
  const path = `/organizations/${organization.id}/approvals/${r.id}`;
  const body = decisionSchema.safeParse({ decision: act === "reject" ? "reject" : "approve", reason: act === "reject" ? reason : "", onBehalfOf: as || null });
  const run = useAction(async () => {
    if (act === "withdraw") {
      await change("POST", `${path}/cancel`, doneSchema);
      toast("Your request is withdrawn.");
    } else {
      setTried(true);
      if (!body.success) return;
      const { status } = await change("POST", `${path}/decide`, decisionResultSchema, body.data);
      toast(act === "reject" ? "Rejected." : status === "approved" ? "Approved." : "Your approval is saved. Someone else must agree too.");
    }
    close();
    go.goBack();
  });
  const what = `${NAMES[r.operation]}${r.amount === null ? "" : `, ${taka(r.amount)}`}. Asked by ${r.createdByName}.`;
  const [title, label] = { approve: ["Approve this request?", "Yes, approve"], reject: ["Reject this request?", "Reject"], withdraw: ["Withdraw this request?", "Yes, withdraw"] }[act] as [string, string];
  return (
    <Sheet title={title} about={what} onClose={close}>
      {act !== "withdraw" && forOthers.length > 0 && <PickField label="Decide as" value={as} onChange={setAs} options={[{ value: "", label: "Myself" }, ...forOthers.map((d) => ({ value: d.fromMembershipId, label: `For ${d.fromName}` }))]} />}
      {act === "reject" && <Field label="Reason" value={reason} onChangeText={setReason} multiline maxLength={500} hint="The person who asked can read it." error={tried ? body.error?.issues[0]?.message : undefined} />}
      <Failure error={run.error} />
      <View style={{ gap: 8 }}>
        <Button label={label} kind={act === "approve" ? "primary" : "danger"} busy={run.busy} onPress={run.start} />
        <Button label="Not now" kind="quiet" onPress={close} />
      </View>
    </Sheet>
  );
}
