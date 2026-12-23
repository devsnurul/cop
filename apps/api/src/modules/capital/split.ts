/** Splits an amount exactly. Leftover poisha go to the largest remainders, then by ID, so the result is always the same. */
export function split(amount: bigint, parts: { id: string; quantity: bigint }[]): Map<string, bigint> {
  const total = parts.reduce((sum, p) => sum + p.quantity, 0n);
  if (total <= 0n || parts.some((p) => p.quantity < 0n)) throw new Error("Nothing to split by");
  const shares = parts.map((p) => ({ id: p.id, amount: (amount * p.quantity) / total, rest: (amount * p.quantity) % total }));
  const left = amount - shares.reduce((sum, s) => sum + s.amount, 0n);
  const order = [...shares].sort((a, b) => (a.rest === b.rest ? (a.id < b.id ? -1 : 1) : a.rest > b.rest ? -1 : 1));
  const extra = new Set(order.slice(0, Number(left)).map((s) => s.id));
  return new Map(shares.map((s) => [s.id, s.amount + (extra.has(s.id) ? 1n : 0n)]));
}
