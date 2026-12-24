import { formatTaka, formatUnits, type ApprovalRequest, type Feature, type Operation, type Role, type Tiers } from "@cop/contracts";
import { methodName, taka } from "@/components/finance";
import { formatDay } from "@/lib/dates";

export const NAMES: Record<Operation, string> = {
  approval_policy: "Change an approval rule",
  organization_security: "Change the 2FA rule",
  membership_application: "Accept a new member",
  shareholder_registration: "Register a shareholder",
  journal_entry: "Post an accounting entry",
  journal_reversal: "Reverse an accounting entry",
  opening_balance: "Bring in balances from old books",
  period_reopen: "Reopen an accounting period",
  share_change: "Change share ownership",
  unit_change: "Change who holds units",
  capital_call: "Ask shareholders to commit money",
  commitment_cancel: "Cancel what someone still owes",
  contribution: "Confirm money paid in",
  unit_issue: "Issue units for money received",
  withdrawal: "Withdraw from a fund",
  capital_return: "Return capital",
  payout: "Confirm a payment to a shareholder",
  investment_funding: "Put money into an investment",
  investment_income: "Record investment income",
  investment_sale: "Record a sale",
  investment_valuation: "Record a valuation",
  expense: "Record an expense",
  distribution: "Share profit",
  valuation_limit: "Change how old a valuation may be",
  due_payment: "Confirm a payment of fees",
  due_waiver: "Waive a fee",
  club_money: "Record club income or spending",
  club_money_reversal: "Reverse a club money record",
};
/** Requests that belong to one part of the site. The others can happen in every organization. */
const PART: Partial<Record<Operation, Feature>> = {
  due_payment: "people", due_waiver: "people", club_money: "people", club_money_reversal: "people",
  shareholder_registration: "investing", share_change: "investing", unit_change: "investing", capital_call: "investing", commitment_cancel: "investing", contribution: "investing", unit_issue: "investing",
  withdrawal: "investing", capital_return: "investing", payout: "investing", investment_funding: "investing", investment_income: "investing", investment_sale: "investing", investment_valuation: "investing",
  expense: "investing", distribution: "investing", valuation_limit: "investing",
};
/** For lists of rules and choices. It hides words and decides nothing. */
export const isUsed = (operation: Operation, features: readonly Feature[]) => {
  const part = PART[operation];
  return !part || features.includes(part);
};
export const STATUS: Record<ApprovalRequest["status"], string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected", cancelled: "Withdrawn" };
const asText = (value: unknown) => (typeof value === "string" ? value : "");

export function describeTiers(tiers: Tiers, roles: Role[]) {
  return tiers
    .map((tier) => {
      const limit = tier.upTo ? `Up to ৳${formatTaka(tier.upTo)}: ` : tiers.length > 1 ? "Above that: " : "";
      return limit + describeSteps(tier.steps, roles);
    })
    .join(" ");
}
function describeSteps(steps: Tiers[number]["steps"], roles: Role[]) {
  return steps
    .map((step, i) => {
      const who = step.roleId ? `with the role ${roles.find((r) => r.id === step.roleId)?.name ?? "chosen for this step"}` : "allowed to approve";
      const deadline = step.deadlineHours ? `, within ${step.deadlineHours} hours` : "";
      return `${steps.length > 1 ? `Step ${i + 1}: ` : ""}${step.requiredCount} ${step.requiredCount === 1 ? "person" : "people"} ${who}${deadline}.`;
    })
    .join(" ");
}

/** One request in plain words. */
export function describe({ operation, payload }: ApprovalRequest, roles: Role[]): string {
  const amount = taka(asText(payload.amount) || "0");
  switch (operation) {
    case "membership_application":
      return `${asText(payload.applicant)}: "${asText(payload.message)}"`;
    case "shareholder_registration":
      return `${asText(payload.legalName)} (${payload.kind === "entity" ? "company or group" : "person"})`;
    case "organization_security":
      return payload.requireMfa ? "Require 2FA for every member" : "Stop requiring 2FA for every member";
    case "journal_entry": {
      const lines = payload.lines as { account: string; debit: string | null; credit: string | null }[];
      return `${asText(payload.date)}, ${asText(payload.description)}. ${lines.map((l) => `${l.account}: ${l.debit ? "debit" : "credit"} ৳${formatTaka(l.debit ?? l.credit ?? "0")}`).join("; ")}`;
    }
    case "opening_balance": {
      const lines = payload.lines as { account: string; shareholder: string | null; investment: string | null; units: string | null; debit: string | null; credit: string | null }[];
      const one = (l: (typeof lines)[number]) =>
        `${l.account}${l.shareholder ? ` of ${l.shareholder}` : ""}${l.investment ? ` in ${l.investment}` : ""}: ${l.debit ? "debit" : "credit"} ${taka(l.debit ?? l.credit ?? "0")}${l.units ? ` for ${formatUnits(l.units)} units` : ""}`;
      return `${payload.fund ? asText(payload.fund) : "The organization itself"}, on ${formatDay(asText(payload.date))}. ${lines.map(one).join("; ")}`;
    }
    case "journal_reversal":
      return `Reverse entry ${String(payload.entryNo)} (${asText(payload.description)}) on ${asText(payload.date)}. Reason: ${asText(payload.reason)}`;
    case "period_reopen":
      return `Reopen ${asText(payload.startDate)} to ${asText(payload.endDate)}. Reason: ${asText(payload.reason)}`;
    case "share_change": {
      const [who, to, count] = [asText(payload.shareholder), asText(payload.toShareholder), `${asText(payload.shares)} ${asText(payload.shareClass)} shares`];
      const what = payload.kind === "issue" ? `Issue ${count} to ${who}` : payload.kind === "transfer" ? `Transfer ${count} from ${who} to ${to}` : `Cancel ${count} held by ${who}`;
      return `${what}, from ${asText(payload.effectiveDate)}. Reason: ${asText(payload.reason)}`;
    }
    case "unit_change": {
      const [who, to, count] = [asText(payload.shareholder), asText(payload.toShareholder), `${formatUnits(asText(payload.units))} units of ${asText(payload.fund)}`];
      const what = payload.kind === "issue" ? `Issue ${count} to ${who}` : payload.kind === "transfer" ? `Transfer ${count} from ${who} to ${to}` : `Cancel ${count} held by ${who}`;
      return `${what}. Reason: ${asText(payload.reason)}`;
    }
    case "capital_call": {
      const lines = payload.lines as { shareholder: string; amount: string }[];
      return `${asText(payload.fund)}, due ${formatDay(asText(payload.dueDate))}. ${lines.map((l) => `${l.shareholder}: ${taka(l.amount)}`).join("; ")}. Reason: ${asText(payload.reason)}`;
    }
    case "commitment_cancel":
      return `${asText(payload.shareholder)} no longer owes ${asText(payload.fund)} the last ${taka(String(payload.outstanding))}. Reason: ${asText(payload.reason)}`;
    case "contribution":
      return `${amount} from ${asText(payload.shareholder)} to ${asText(payload.fund)} on ${formatDay(asText(payload.receivedOn))}. ${methodName(payload.method as "cash")}, reference ${asText(payload.reference)}. ${payload.documentId ? "Proof of payment is with the shareholder's documents." : "No proof of payment is attached."} Check that the money arrived.`;
    case "unit_issue":
      return `Issue units in ${asText(payload.fund)} to ${asText(payload.shareholder)} for ${amount} already received.`;
    case "withdrawal":
      return `${asText(payload.shareholder)} gives back ${formatUnits(asText(payload.units))} units of ${asText(payload.fund)} for about ${taka(asText(payload.estimate))}. The exact amount is worked out when this is approved. Reason: ${asText(payload.reason)}`;
    case "capital_return":
      return `Return ${amount} of capital from ${asText(payload.fund)} to all holders. Reason: ${asText(payload.reason)}`;
    case "payout":
      return `${amount} was paid to ${asText(payload.shareholder)} on ${formatDay(asText(payload.paidOn))}. ${methodName(payload.method as "cash")}, reference ${asText(payload.reference)}.`;
    case "investment_funding":
      return `Put ${amount} into ${asText(payload.investment)} on ${formatDay(asText(payload.date))}. ${asText(payload.description)}`;
    case "investment_income":
      return `${amount} income from ${asText(payload.investment)} on ${formatDay(asText(payload.date))}. ${asText(payload.description)}`;
    case "investment_sale":
      return `${payload.costSold ? `Part of ${asText(payload.investment)}, which cost ${taka(asText(payload.costSold))},` : `All of ${asText(payload.investment)}`} was sold for ${amount} on ${formatDay(asText(payload.date))}. ${asText(payload.description)}`;
    case "investment_valuation":
      return `${asText(payload.investment)} is worth ${taka(asText(payload.value))} on ${formatDay(asText(payload.valuedOn))}. How: ${asText(payload.method)}`;
    case "expense":
      return `${amount} paid by ${asText(payload.fund)}${payload.investment ? ` for ${asText(payload.investment)}` : ""} on ${formatDay(asText(payload.date))}. ${asText(payload.description)}`;
    case "distribution":
      return `Share ${taka(asText(payload.declared))} of profit from ${asText(payload.targetName)} between ${String(payload.people)} people, ${payload.manual ? "with amounts entered by hand" : "by what they hold"}, paid ${formatDay(asText(payload.payOn))}. Each person's amount is under Profit sharing. Reason: ${asText(payload.reason)}`;
    case "due_payment": {
      const lines = payload.lines as { fee: string; periodStart: string; amount: string }[];
      return `${asText(payload.person)} paid on ${formatDay(asText(payload.receivedOn))}. ${methodName(payload.method as "cash")}, reference ${asText(payload.reference)}. It goes on: ${lines.map((l) => `${l.fee} from ${formatDay(l.periodStart)}, ${taka(l.amount)}`).join("; ")}. Check that the money arrived.`;
    }
    case "due_waiver":
      return `${asText(payload.person)} no longer owes ${taka(asText(payload.outstanding))} for ${asText(payload.fee)} from ${formatDay(asText(payload.periodStart))}. Reason: ${asText(payload.reason)}`;
    case "club_money":
      return `${amount} ${payload.kind === "income" ? "came in" : "was spent"} on ${formatDay(asText(payload.date))}. ${asText(payload.description)}. Account: ${asText(payload.account)}.${payload.event ? ` For ${asText(payload.event)}.` : ""} ${methodName(payload.method as "cash")}, reference ${asText(payload.reference)}.`;
    case "club_money_reversal":
      return `Cancel ${amount} of ${payload.person ? `fees from ${asText(payload.person)}` : `${payload.kind === "income" ? "income" : "spending"}, ${asText(payload.description)}`}, recorded for ${formatDay(asText(payload.originalDate))} with reference ${asText(payload.reference)}. The reversal is dated ${formatDay(asText(payload.date))}.${payload.person ? " The fees become unpaid again." : ""} Reason: ${asText(payload.reason)}`;
    case "valuation_limit":
      return `Allow valuations up to ${String(payload.days)} days old`;
    case "approval_policy":
      return `New rule for "${NAMES[payload.operation as Operation]}". ${describeTiers(payload.tiers as Tiers, roles)}`;
  }
}
