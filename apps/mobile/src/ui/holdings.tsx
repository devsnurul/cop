import { commitmentSchema, formatUnits, shareholderSchema, shareholderStatementSchema, type Commitment, type ShareholderStatement } from "@cop/contracts";
import { View } from "react-native";
import { z } from "zod";
import { formatDay, todayIn } from "../lib/dates";
import { summarize } from "../lib/holdings";
import { percent, taka } from "../lib/money";
import { useOrganization, useOrgQuery } from "../lib/organization";
import { useGo } from "../navigation";
import { Badge, List, Money, Row, Txt } from "./kit";
import { BigAmount, Figures, Split } from "./money";

/** My own shareholder records. Most people have one or none. */
export function useMyShareholders() {
  const { organization, parts } = useOrganization();
  const all = useOrgQuery("/shareholders", z.array(shareholderSchema), parts.holdings);
  return { ...all, mine: (all.data ?? []).filter((s) => s.membershipId === organization.myMembershipId && s.status === "active") };
}
export const useStatement = (shareholderId: string) => useOrgQuery(`/reports/shareholders/${shareholderId}`, shareholderStatementSchema);
export function useCommitments() {
  const { parts } = useOrganization();
  return useOrgQuery("/commitments", z.array(commitmentSchema), parts.commitments);
}

/** What someone owns, and what of it is only on paper. */
export function Owned({ statement: s, named }: { statement: ShareholderStatement; named?: boolean }) {
  const { value, capital, gain, withdrawable, empty } = summarize(s);
  if (empty) return <Txt color="stageMuted">No shares or units yet. They appear here when your first payment is confirmed.</Txt>;
  return (
    <View style={{ gap: 18 }}>
      <BigAmount label={named ? `You own, as ${s.legalName}` : "You own"} amount={value}>
        <Txt size="sm" color="stageMuted">{gain < 0n ? `${taka(-gain)} less than the capital put in.` : withdrawable > 0n ? `Withdrawing everything now would pay ${taka(withdrawable)}.` : "What your units in funds are worth now."}</Txt>
      </BigAmount>
      <Split parts={[{ label: gain < 0n ? "What is left of the capital" : "Capital in the funds", amount: gain < 0n ? value : capital, tone: "solid" }, { label: "Gain, some of it only on paper", amount: gain, tone: "paper" }]} />
    </View>
  );
}

/** The other numbers of the statement. */
export function OwnedFigures({ statement: s }: { statement: ShareholderStatement }) {
  const { outstanding, owedToThem, profitPaid, returned } = summarize(s);
  return (
    <Figures
      items={[
        { label: "Still to pay", value: taka(outstanding) },
        ...(owedToThem > 0n ? [{ label: "Owed to you", value: taka(owedToThem), note: "Agreed, not paid yet." }] : []),
        { label: "Received as profit", value: taka(profitPaid) },
        { label: "Withdrawn or returned", value: taka(returned) },
      ]}
    />
  );
}

export function HeldFunds({ statement: s }: { statement: ShareholderStatement }) {
  const go = useGo();
  const { parts } = useOrganization();
  return (
    <List>
      {s.funds.map((f) => (
        <Row
          key={f.poolId} title={f.name} about={`${formatUnits(f.units)} units, ${percent(f.units, f.totalUnits)}`} right={<Money>{taka(f.value)}</Money>}
          {...(parts.funds ? { onPress: () => go.navigate("Fund", { id: f.poolId, name: f.name }) } : {})}
        />
      ))}
    </List>
  );
}

const KINDS = { opening: "Capital from the old books", contribution: "Paid in", withdrawal: "Withdrawn", capital_return: "Capital returned", distribution: "Share of profit" };
export function Movements({ statement: s, most }: { statement: ShareholderStatement; most: number }) {
  return (
    <List>
      {s.movements.slice(0, most).map((m, i) => (
        <Row key={i} title={KINDS[m.kind]} about={[m.fund, m.paid ? formatDay(m.date) : `due ${formatDay(m.date)}, not paid yet`].filter(Boolean).join(", ")} right={<Money>{taka(m.amount)}</Money>} />
      ))}
    </List>
  );
}

/** What was agreed and is not paid. Pressing one reports the payment, when the person may do that. */
export function OpenCommitments({ list, names }: { list: Commitment[]; names?: boolean }) {
  const { organization, can } = useOrganization();
  const go = useGo();
  const today = todayIn(organization.timezone);
  return (
    <List>
      {list.map((c) => (
        <Row
          key={c.id} title={names ? c.legalName : c.poolName} right={<Money>{taka(c.outstanding)}</Money>}
          below={
            <View style={{ gap: 5 }}>
              <Txt size="sm" color="muted">{names && `${c.poolName}. `}Due {formatDay(c.dueDate)}.{c.paid !== "0" && ` ${taka(c.paid)} of ${taka(c.amount)} is paid.`}</Txt>
              {c.dueDate < today && <Badge label="Overdue" tone="destructive" />}
            </View>
          }
          {...(can("contribution.create") ? { onPress: () => go.navigate("ReportPayment", { poolId: c.poolId, commitmentId: c.id }) } : {})}
        />
      ))}
    </List>
  );
}
