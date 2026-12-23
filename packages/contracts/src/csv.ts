import { parseTaka } from "./money";

export type BankLine = { postedOn: string; amount: string; description: string };

function cells(line: string): string[] {
  const found = [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^",]*))/g)];
  return found.map((m) => (m[1]?.replaceAll('""', '"') ?? m[2] ?? "").trim());
}

/** Reads "date, description, amount" lines. Money out is negative. Every line must be right, so nothing is left out by accident. */
export function parseBankCsv(text: string): { lines: BankLine[] } | { error: string } {
  const lines: BankLine[] = [];
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (const [i, row] of rows.entries()) {
    if (row.trim() === "") continue;
    const [date = "", description = "", money = "", ...rest] = cells(row);
    const amount = parseTaka(money.replace(/^-/, ""));
    const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().startsWith(date);
    if (i === 0 && !/\d/.test(date)) continue; // The heading.
    if (!real || amount === null || amount === "0" || rest.length > 0) return { error: `Line ${i + 1} can't be read. Each line needs a date such as 2026-01-31, a description, and an amount that is not zero.` };
    lines.push({ postedOn: date, description, amount: money.startsWith("-") ? `-${amount}` : amount });
  }
  return lines.length > 0 ? { lines } : { error: "There are no lines to add." };
}
