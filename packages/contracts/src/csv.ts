import type { z } from "zod";
import { personImportSchema } from "./clubs";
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

const PERSON_COLUMNS = { name: "Name", memberNo: "Member number", category: "Category", joinedOn: "Joined on", phone: "Phone", email: "Email", bornOn: "Born on", contact: "Contact" };
type PersonText = Record<keyof typeof PERSON_COLUMNS, string>;
/** The heading of the file, which is also the order of its columns. */
export const PEOPLE_CSV_HEAD = Object.values(PERSON_COLUMNS).join(",");
const personRow = personImportSchema.shape.people.element;
/** One line of a member list. `person` is null when `error` says what is wrong with it. */
export type PersonRow = { line: number; text: PersonText; person: z.output<typeof personRow> | null; error: string | null };

/** Reads a member list. Only the name must be filled in. Someone without a joining date joined `today`. */
export function parsePeopleCsv(text: string, today: string): PersonRow[] {
  const numbers = new Map<string, number>();
  return text.replace(/^\uFEFF/, "").split(/\r?\n/).flatMap((row, i): PersonRow[] => {
    const found = cells(row);
    if (found.every((c) => c === "") || (i === 0 && found[0]?.toLowerCase() === "name")) return [];
    const line = i + 1;
    const keys = Object.keys(PERSON_COLUMNS) as (keyof PersonText)[];
    const filled = Object.fromEntries(keys.map((key, at) => [key, found[at] ?? ""])) as PersonText;
    const values = { ...filled, joinedOn: filled.joinedOn || today };
    const wrong = (error: string) => [{ line, text: values, person: null, error }];
    if (found.length > keys.length) return wrong(`This line has more than ${keys.length} columns.`);
    const read = personRow.safeParse({ ...values, bornOn: values.bornOn || null });
    if (!read.success) {
      const [issue] = read.error.issues;
      const label = PERSON_COLUMNS[issue?.path[0] as keyof PersonText];
      return wrong(`${label}: ${label.endsWith(" on") ? "Write the date as 2026-01-31." : (issue?.message ?? "")}`);
    }
    const number = read.data.memberNo.toLowerCase();
    const before = numbers.get(number);
    if (number && before) return wrong(`Member number ${read.data.memberNo} is also on line ${before}.`);
    numbers.set(number, line);
    return [{ line, text: values, person: read.data, error: null }];
  });
}
