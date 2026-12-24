import type { FeePlan } from "@cop/contracts";

/** Puts money on the fees in the order given, oldest first, but not where other money already waits for approval. What is left over is on no fee. */
export function spread(received: bigint, fees: { id: string; outstanding: string; waiting: string }[]): Map<string, bigint> {
  const parts = new Map<string, bigint>();
  let left = received;
  for (const { id, outstanding, waiting } of fees) {
    const owed = BigInt(outstanding) - BigInt(waiting);
    const part = left < owed ? left : owed;
    if (part <= 0n) continue;
    parts.set(id, part);
    left -= part;
  }
  return parts;
}

/** Fees in a request that other money already went to, or waits for. The same payment may have been entered twice. */
export function otherMoney(lines: { dueId: string; amount: string }[], fees: { id: string; paid: string; waiting: string }[]) {
  return lines.flatMap(({ dueId, amount }) => {
    const fee = fees.find((f) => f.id === dueId);
    const others = BigInt(fee?.waiting ?? "0") - BigInt(amount);
    return fee && (fee.paid !== "0" || others > 0n) ? [{ dueId, paid: fee.paid, waiting: (others > 0n ? others : 0n).toString() }] : [];
  });
}

type Repeating = Exclude<FeePlan["period"], "once">;
/** How many months a period has, and how many periods before and after this one can be chosen. */
const SPANS: Record<Repeating, [months: number, before: number, after: number]> = { monthly: [1, 12, 3], quarterly: [3, 4, 2], yearly: [12, 2, 1] };

/** The periods a fee can be for, each by its first day. `now` is the one that `today` is in. */
export function periodsFor(period: Repeating, today: string) {
  const [months, before, after] = SPANS[period];
  const current = Math.floor(((Number(today.slice(0, 4)) - 1970) * 12 + Number(today.slice(5, 7)) - 1) / months);
  const first = (at: number) => new Date(Date.UTC(1970, at * months, 1)).toISOString().slice(0, 10);
  const year = (at: number) => first(at).slice(0, 4);
  const monthName = (day: string) => new Date(day).toLocaleDateString(undefined, { month: "long", timeZone: "UTC" });
  const last = (at: number) => new Date(Date.parse(first(at + 1)) - 86_400_000).toISOString().slice(0, 10);
  const label = (at: number) => ({ monthly: `${monthName(first(at))} ${year(at)}`, quarterly: `${monthName(first(at))} to ${monthName(last(at))} ${year(at)}`, yearly: year(at) })[period];
  return { now: first(current), options: Array.from({ length: before + after + 1 }, (_, i) => current - before + i).map((at) => ({ value: first(at), label: label(at) })) };
}
