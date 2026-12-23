import { z } from "zod";

/** Poisha as text. 15 digits stay exact in every JavaScript number, so nothing is ever rounded. `abort` keeps later checks from calculating with something that is not a number. */
export const amountSchema = z.string().regex(/^[1-9]\d{0,14}$/, { error: "Enter an amount above zero.", abort: true });

/** "1,234.5" becomes "123450". Returns null when it is not an amount. */
export function parseTaka(text: string): string | null {
  const match = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(text.replaceAll(",", "").trim());
  if (!match) return null;
  return BigInt((match[1] ?? "") + (match[2] ?? "").padEnd(2, "0")).toString();
}

/** "123450" becomes "1,234.50", grouped the way Bangladesh writes numbers. */
export function formatTaka(poisha: string): string {
  const value = BigInt(poisha);
  const digits = (value < 0n ? -value : value).toString().padStart(3, "0");
  return `${value < 0n ? "-" : ""}${new Intl.NumberFormat("en-IN").format(BigInt(digits.slice(0, -2)))}.${digits.slice(-2)}`;
}
