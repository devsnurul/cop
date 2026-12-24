/**
 * Shows what each person would get before anyone asks for it. The API works it out again and decides.
 * These are the same rules as in apps/api/src/modules/capital/split.ts, and a test compares the two.
 */
export function split(amount: bigint, parts: { id: string; quantity: bigint }[]): Map<string, bigint> {
  const total = parts.reduce((sum, p) => sum + p.quantity, 0n);
  if (total <= 0n) return new Map();
  const shares = parts.map((p) => ({ id: p.id, amount: (amount * p.quantity) / total, rest: (amount * p.quantity) % total }));
  const left = amount - shares.reduce((sum, s) => sum + s.amount, 0n);
  const order = [...shares].sort((a, b) => (a.rest === b.rest ? (a.id < b.id ? -1 : 1) : a.rest > b.rest ? -1 : 1));
  const extra = new Set(order.slice(0, Number(left)).map((s) => s.id));
  return new Map(shares.map((s) => [s.id, s.amount + (extra.has(s.id) ? 1n : 0n)]));
}

/** Half up, in whole poisha. `bp` is in hundredths of a percent. */
export const withheld = (gross: bigint, bp: number) => (gross * BigInt(bp) + 5_000n) / 10_000n;
