import { formatTaka, PAYMENT_METHODS } from "@cop/contracts";

export const taka = (poisha: string | bigint) => {
  const text = poisha.toString();
  return text.startsWith("-") ? `-৳${formatTaka(text.slice(1))}` : `৳${formatTaka(text)}`;
};
export const add = (amounts: string[]) => amounts.reduce((sum, a) => sum + BigInt(a), 0n);

/** Exact to two decimals, cut and not rounded, so parts never add up to more than 100%. */
export function percent(part: string, whole: string) {
  const hundredths = BigInt(whole) === 0n ? 0n : (BigInt(part) * 10_000n) / BigInt(whole);
  const size = hundredths < 0n ? -hundredths : hundredths;
  return `${hundredths < 0n ? "-" : ""}${size / 100n}.${String(size % 100n).padStart(2, "0")}%`;
}
/** For drawing only: how much of a whole, from 0 to 1. The amounts are always written beside it. */
export const fraction = (part: string | bigint, whole: string | bigint) => {
  const [p, w] = [BigInt(part), BigInt(whole)];
  return w <= 0n || p <= 0n ? 0 : Number(((p < w ? p : w) * 10_000n) / w) / 10_000;
};

const METHOD_NAMES: Record<(typeof PAYMENT_METHODS)[number], string> = { bank_transfer: "Bank transfer", cheque: "Cheque", cash: "Cash", other: "Other" };
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const METHODS = PAYMENT_METHODS.map((value) => ({ value, label: METHOD_NAMES[value] }));
export const methodName = (method: string) => METHOD_NAMES[method as PaymentMethod] ?? "Other";

/** False when the API gave only a part of a profit split, such as the approver's own line. A part must never look like all of it. */
export const isWholeSplit = (lines: { gross: string }[], { people, declared }: Record<string, unknown>) =>
  lines.length === people && add(lines.map((l) => l.gross)).toString() === declared;

/** Fees in a request that other money already went to, or waits for. The same payment may have been entered twice. */
export function otherMoney(lines: { dueId: string; amount: string }[], fees: { id: string; paid: string; waiting: string }[]) {
  return lines.flatMap(({ dueId, amount }) => {
    const fee = fees.find((f) => f.id === dueId);
    const others = BigInt(fee?.waiting ?? "0") - BigInt(amount);
    return fee && (fee.paid !== "0" || others > 0n) ? [{ dueId, paid: fee.paid, waiting: (others > 0n ? others : 0n).toString() }] : [];
  });
}
