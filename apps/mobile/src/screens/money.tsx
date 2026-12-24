import { PiggyBank, ReceiptText } from "../ui/icons";
import { approvalListSchema, clubSummarySchema, contributionInputSchema, createdSchema, dueSchema, formatTaka, fundDetailsSchema, fundSchema, formatUnits, parseTaka, shareholderSchema, type Commitment, type Fund as FundRecord } from "@cop/contracts";
import { useState } from "react";
import { View } from "react-native";
import { z } from "zod";
import { formatDay, todayIn } from "../lib/dates";
import { openCommitments } from "../lib/holdings";
import { add, METHODS, percent, taka, type PaymentMethod } from "../lib/money";
import { useOrgAll, useOrganization, useOrgPages, useOrgQuery } from "../lib/organization";
import { useChange } from "../lib/session";
import { useGo, type RouteOf } from "../navigation";
import { HeldFunds, Movements, OpenCommitments, Owned, OwnedFigures, useCommitments, useMyShareholders, useStatement } from "../ui/holdings";
import { DateField, PickField } from "../ui/inputs";
import { Badge, Button, Card, Choices, Empty, Failure, Field, fieldError, List, Loaded, Loading, Money as Amount, Notice, Pages, Row, Screen, Section, TextButton, Txt, useAction, WebRow } from "../ui/kit";
import { BigAmount, Figures, Split } from "../ui/money";
import { DueRow } from "../ui/records";
import { useToast } from "../ui/toast";

export function Money() {
  const { parts, organization } = useOrganization();
  const [fees, investing] = [parts.allFees || parts.ownFees, parts.funds || parts.commitments || parts.holdings];
  const [shown, setShown] = useState<"investing" | "fees">(investing ? "investing" : "fees");
  return (
    <Screen>
      {fees && investing && <Choices label="Show" value={shown} onChange={setShown} options={[{ value: "investing", label: "Investing" }, { value: "fees", label: parts.allFees ? "Fees" : "My fees" }]} />}
      {investing && shown === "investing" ? <Investing /> : parts.allFees ? <AllFees /> : <MyFees />}
      <List>
        {parts.allFees && <WebRow title="Record a payment, charge or waive a fee" about="On the website" path={`/organizations/${organization.id}/fees`} />}
        {investing && <WebRow title="Investments, payments and profit sharing" about="On the website" path={`/organizations/${organization.id}/funds`} />}
        {!parts.allFees && !investing && <WebRow title="My fees on the website" path={`/organizations/${organization.id}/fees`} />}
      </List>
    </Screen>
  );
}

// ---- Fees of a club

function MyFees() {
  const [unpaid, all] = [useOrgAll("/dues?status=unpaid", dueSchema), useOrgPages("/dues?status=all", dueSchema)];
  return (
    <>
      <Loaded query={unpaid} rows={1}>
        {(list) => {
          const late = add(list.filter((d) => d.status === "overdue").map((d) => d.outstanding));
          return (
            <>
              <Card>
                <BigAmount label="You owe" amount={add(list.map((d) => d.outstanding))}>
                  <Txt color={late > 0n ? "destructive" : "muted"} weight={late > 0n ? 600 : 400}>{late > 0n ? `${taka(late)} is overdue.` : "Nothing is overdue."}</Txt>
                </BigAmount>
                <Txt size="sm" color="muted">Pay the club directly. The fee shows as paid once two people in the club confirmed it.</Txt>
              </Card>
              {list.length > 0 && <Section title="To pay"><List>{list.map((d) => <DueRow key={d.id} due={d} />)}</List></Section>}
            </>
          );
        }}
      </Loaded>
      <Section title="All my fees">
        <Pages query={all} empty={<Empty icon={ReceiptText} title="No fee was charged to you yet">If you expected one, ask the club to link your account to your member record.</Empty>}>
          {(list) => <List>{list.map((d) => <DueRow key={d.id} due={d} />)}</List>}
        </Pages>
      </Section>
    </>
  );
}

function AllFees() {
  const [status, setStatus] = useState<"unpaid" | "all">("unpaid");
  const dues = useOrgPages(`/dues?status=${status}`, dueSchema);
  return (
    <>
      <Loaded query={useOrgQuery("/club-money/summary", clubSummarySchema)} rows={1}>
        {(s) => (
          <Card>
            <BigAmount label="Unpaid" amount={s.unpaid}>
              <Txt color={s.peopleOverdue > 0 ? "destructive" : "muted"} weight={s.peopleOverdue > 0 ? 600 : 400}>{s.peopleOverdue > 0 ? `${taka(s.overdue)} is overdue, from ${s.peopleOverdue} ${s.peopleOverdue === 1 ? "person" : "people"}.` : "Nobody is late."}</Txt>
            </BigAmount>
            <Figures items={[{ label: "Fees paid this year", value: taka(s.fees) }, { label: "Spent this year", value: taka(s.spending) }]} />
          </Card>
        )}
      </Loaded>
      <Section title="Who owes what">
        <Choices label="Show" value={status} onChange={setStatus} options={[{ value: "unpaid", label: "Unpaid" }, { value: "all", label: "All fees" }]} />
        <Pages query={dues} empty={<Empty icon={ReceiptText} title={status === "unpaid" ? "Nothing is unpaid" : "No fee was charged yet"} />}>
          {(list) => <List>{list.map((d) => <DueRow key={d.id} due={d} people />)}</List>}
        </Pages>
      </Section>
    </>
  );
}

// ---- Money of an investment group

function Investing() {
  const { parts, organization, canAll } = useOrganization();
  const holders = useMyShareholders();
  if (parts.holdings && holders.isPending && !holders.error) return <Loading />;
  return (
    <>
      {holders.mine.map((s) => <MyHoldings key={s.id} id={s.id} named={holders.mine.length > 1} />)}
      {holders.mine.length === 0 && parts.holdings && !canAll("fund.read") && <Empty icon={PiggyBank} title="You hold nothing here yet">Someone in {organization.name} must register you as a shareholder first. Then your money appears here.</Empty>}
      {parts.commitments && <MyCommitments mine={holders.mine.map((s) => s.id)} />}
      {parts.funds && (holders.mine.length === 0 || canAll("fund.read")) && <Funds />}
    </>
  );
}

function MyHoldings({ id, named }: { id: string; named: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Loaded query={useStatement(id)}>
      {(s) => (
        <>
          <Card><Owned statement={s} named={named} /></Card>
          <Card><OwnedFigures statement={s} /></Card>
          {s.funds.length > 0 && <Section title="My funds"><HeldFunds statement={s} /></Section>}
          {s.movements.length > 0 && (
            <Section title="Money in and out" action={s.movements.length > 5 && <TextButton label={open ? "Show fewer" : `See all ${s.movements.length}`} onPress={() => setOpen(!open)} />}>
              <Movements statement={s} most={open ? s.movements.length : 5} />
            </Section>
          )}
        </>
      )}
    </Loaded>
  );
}

/** Mine, or everyone's for people who may see those. */
function MyCommitments({ mine }: { mine: string[] }) {
  const { canAll } = useOrganization();
  const everyone = canAll("contribution.read");
  const { data } = useCommitments();
  const own = (data ?? []).filter((c) => mine.includes(c.shareholderId));
  const [ownOpen, others] = [openCommitments(own), everyone ? openCommitments((data ?? []).filter((c) => !mine.includes(c.shareholderId))) : []];
  const [all, setAll] = useState(false);
  return (
    <>
      {ownOpen.length > 0 && <Section title="You still have to pay"><OpenCommitments list={ownOpen} /></Section>}
      {others.length > 0 && (
        <Section title="Others still have to pay" action={others.length > 5 && <TextButton label={all ? "Show fewer" : `See all ${others.length}`} onPress={() => setAll(!all)} />}>
          <OpenCommitments list={all ? others : others.slice(0, 5)} names />
        </Section>
      )}
    </>
  );
}

function Funds() {
  const go = useGo();
  return (
    <Section title="Funds">
      <Loaded query={useOrgQuery("/funds", z.array(fundSchema))} empty={<Empty icon={PiggyBank} title="No funds you can see">A fund appears here once you agree to pay into it or hold units in it.</Empty>}>
        {(funds) => (
          <List>
            {funds.map((f) => (
              <Row key={f.id} title={f.name} about={`${f.kind === "fund" ? "Fund" : "Individual investment"}, ${taka(f.cash)} in cash`} right={<Amount>{taka(f.netAssets)}</Amount>} below={f.blocked !== null && <Badge label="Units paused" tone="warning" />} onPress={() => go.navigate("Fund", { id: f.id, name: f.name })} />
            ))}
          </List>
        )}
      </Loaded>
    </Section>
  );
}

const paperOf = (f: FundRecord) => (BigInt(f.paperChange) > 0n ? BigInt(f.paperChange) : 0n);

export function Fund({ route }: RouteOf<"Fund">) {
  const { can, organization } = useOrganization();
  const go = useGo();
  const fund = useOrgQuery(`/funds/${route.params.id}`, fundDetailsSchema);
  const [all, setAll] = useState(false);
  return (
    <Screen footer={can("contribution.create") && can("shareholder.read") && fund.data && <Button label="Report money paid in" onPress={() => go.navigate("ReportPayment", { poolId: route.params.id })} />}>
      <Loaded query={fund}>
        {(f) => (
          <>
            {f.blocked && <Notice tone="warning">{`Units can't be bought or withdrawn now. ${f.blocked}`}</Notice>}
            <Card>
              <BigAmount label="Worth now" amount={f.netAssets} />
              <Split
                parts={[
                  { label: "Cash", amount: BigInt(f.cash), tone: "soft" },
                  // The API gives the fund's debts only inside its value now.
                  { label: "Investments, less debts", amount: BigInt(f.netAssets) - BigInt(f.cash) - paperOf(f), tone: "solid" },
                  { label: "Gain on paper", amount: paperOf(f), tone: "paper" },
                ]}
              />
              <Figures items={[{ label: "Capital paid in", value: taka(f.capital) }, { label: "Profit that can be shared", value: taka(f.distributable) }]} />
            </Card>
            {f.holders.length > 0 && (
              <Section title={f.holders.length === 1 ? "Holder" : `${f.holders.length} holders`} action={f.holders.length > 5 && <TextButton label={all ? "Show fewer" : "See all"} about="holders" onPress={() => setAll(!all)} />}>
                <List>
                  {f.holders.slice(0, all ? undefined : 5).map((h) => (
                    <Row key={h.shareholderId} title={h.legalName} about={`${formatUnits(h.units)} units, ${percent(h.units, f.totalUnits)}`} right={h.outstanding !== "0" && <View style={{ alignItems: "flex-end" }}><Txt size="xs" color="muted">Still to pay</Txt><Amount>{taka(h.outstanding)}</Amount></View>} />
                  ))}
                </List>
              </Section>
            )}
            {f.investments.length > 0 && (
              <Section title="Investments">
                <List>{f.investments.map((i) => <Row key={i.id} title={i.name} about={`${i.category}. Cost ${taka(i.cost)}.${i.lastValued ? ` Valued ${formatDay(i.lastValued)}.` : ""}`} right={<Amount>{taka(i.value)}</Amount>} below={i.status !== "active" && <Badge label={i.status === "planned" ? "Planned" : "Ended"} />} />)}</List>
              </Section>
            )}
            <List><WebRow title="Withdraw, invest and more" about="On the website" path={`/organizations/${organization.id}/funds/${f.id}`} /></List>
          </>
        )}
      </Loaded>
    </Screen>
  );
}

/** Someone else confirms that the money arrived. */
export function ReportPayment({ route }: RouteOf<"ReportPayment">) {
  const { poolId, commitmentId } = route.params;
  const people = useOrgQuery("/shareholders", z.array(shareholderSchema));
  const commitments = useCommitments();
  return (
    <Screen>
      <Loaded query={people}>
        {(all) => {
          const active = all.filter((s) => s.status === "active");
          if (active.length === 0) return <Empty title="No shareholder yet">A payment is always from a registered shareholder. Someone must register you first.</Empty>;
          if (commitments.isPending && commitments.isFetching) return <Loading />;
          return <PaymentForm poolId={poolId} people={active} open={openCommitments(commitments.data ?? []).filter((c) => c.poolId === poolId)} first={commitmentId} />;
        }}
      </Loaded>
    </Screen>
  );
}

function PaymentForm({ poolId, people, open, first }: { poolId: string; people: { id: string; legalName: string; membershipId: string | null }[]; open: Commitment[]; first: string | undefined }) {
  const { organization } = useOrganization();
  const go = useGo();
  const change = useChange();
  const toast = useToast();
  const today = todayIn(organization.timezone);
  const start = open.find((c) => c.id === first);
  const [shareholderId, setShareholder] = useState(start?.shareholderId ?? people.find((p) => p.membershipId === organization.myMembershipId)?.id ?? (people.length === 1 ? people[0]!.id : ""));
  const [commitmentId, setCommitment] = useState(start?.id ?? "");
  const [amount, setAmount] = useState(start ? formatTaka(start.outstanding) : "");
  const [receivedOn, setDay] = useState(today);
  const [method, setMethod] = useState<PaymentMethod>("bank_transfer");
  const [reference, setReference] = useState("");
  const [tried, setTried] = useState(false);
  const theirs = open.filter((c) => c.shareholderId === shareholderId);
  const chosen = theirs.find((c) => c.id === commitmentId);
  // Someone may forget that they already sent this one.
  const pending = useOrgQuery("/approvals?status=pending", approvalListSchema).data ?? [];
  const waiting = chosen ? add(pending.filter((r) => r.operation === "contribution" && r.payload.commitmentId === chosen.id).map((r) => r.amount ?? "0")) : 0n;
  const body = contributionInputSchema.safeParse({ poolId, shareholderId, commitmentId: chosen?.id ?? null, amount: parseTaka(amount) ?? "", receivedOn, method, reference });
  const send = useAction(async () => {
    setTried(true);
    if (!body.success) return;
    await change("POST", `/organizations/${organization.id}/contributions`, createdSchema, body.data);
    toast("Sent for approval.");
    go.goBack();
  });
  const problem = (name: string) => (tried ? body.error?.issues.find((i) => i.path[0] === name)?.message : undefined) ?? fieldError(send.error, name);
  const name = people.find((p) => p.id === shareholderId)?.legalName;
  return (
    <>
      <Txt color="muted">Enter money that was already paid. Someone else checks that it arrived and approves it.</Txt>
      {people.length === 1 || start ? <Card style={{ gap: 2 }}><Txt size="sm" color="muted">Paid by</Txt><Txt weight={600}>{name}</Txt></Card> : (
        <PickField label="Paid by" value={shareholderId} options={people.map((p) => ({ value: p.id, label: p.legalName }))} onChange={(id) => { setShareholder(id); setCommitment(""); }} error={tried && !shareholderId ? "Choose who paid." : undefined} />
      )}
      {theirs.length > 0 && (
        <PickField
          label="Counts towards" value={commitmentId}
          options={[{ value: "", label: "Nothing agreed earlier" }, ...theirs.map((c) => ({ value: c.id, label: `${taka(c.outstanding)} due ${formatDay(c.dueDate)}`, about: c.poolName }))]}
          onChange={(id) => { setCommitment(id); const c = theirs.find((x) => x.id === id); if (c) setAmount(formatTaka(c.outstanding)); }}
        />
      )}
      {waiting > 0n && <Notice tone="warning">{`${taka(waiting)} for this was already reported and waits for approval. Send this only if it is another payment.`}</Notice>}
      <Field label="Amount in taka" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" inputMode="decimal" hint={chosen ? "A part of it is fine too." : "Such as 5000 or 1,250.50"} error={tried && (parseTaka(amount) ?? "0") === "0" ? "Enter an amount, such as 5000 or 1,250.50." : problem("amount")} />
      <DateField label="Paid on" value={receivedOn} max={today} onChange={setDay} />
      <View style={{ gap: 6 }}>
        <Txt size="sm" weight={600}>How</Txt>
        <Choices label="How it was paid" value={method} options={METHODS} onChange={setMethod} />
      </View>
      <Field label="Reference" value={reference} onChangeText={setReference} maxLength={100} autoCapitalize="characters" autoCorrect={false} hint="The number on the bank slip or receipt." error={problem("reference")} />
      <Failure error={send.error} />
      <Button label="Send for approval" busy={send.busy} onPress={send.start} />
    </>
  );
}
