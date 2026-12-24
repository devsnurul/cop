import type { z } from "zod";
import { personImportSchema } from "./clubs";
import { parseTaka } from "./money";

export type BankLine = { postedOn: string; amount: string; description: string };

/** `cells` is null when a quote on that line is out of place. A line break inside quotes becomes a space. */
function readRows(text: string): { line: number; cells: string[] | null }[] {
  const source = text.replace(/^\uFEFF/, "");
  const cell = /(?:[ \t]*"((?:[^"]|"")*)"[ \t]*|([^",\r\n]*))(,|\r?\n|$)/y;
  const rows: { line: number; cells: string[] | null }[] = [];
  let cells: string[] = [];
  for (let at = 0, line = 1, start = 1; ; ) {
    cell.lastIndex = at;
    const m = cell.exec(source);
    const end = m ? cell.lastIndex : source.indexOf("\n", at) + 1 || source.length;
    if (m) cells.push((m[1]?.replaceAll('""', '"') ?? m[2] ?? "").replace(/\s+/g, " ").trim());
    line += source.slice(at, end).split("\n").length - 1;
    at = end;
    if (m?.[3] === ",") continue;
    rows.push({ line: start, cells: m ? cells : null });
    if (m ? m[3] === "" : at === source.length) return rows;
    [cells, start] = [[], line];
  }
}

/** Reads "date, description, amount" lines. Money out is negative. Every line must be right, so nothing is left out by accident. */
export function parseBankCsv(text: string): { lines: BankLine[] } | { error: string } {
  const lines: BankLine[] = [];
  for (const { line, cells } of readRows(text)) {
    if (cells?.join("") === "") continue;
    const [date = "", description = "", money = "", ...rest] = cells ?? [];
    const amount = parseTaka(money.replace(/^-/, ""));
    const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().startsWith(date);
    if (line === 1 && cells && !/\d/.test(date)) continue; // The heading.
    if (!real || amount === null || amount === "0" || rest.length > 0) return { error: `Line ${line} can't be read. Each line needs a date such as 2026-01-31, a description, and an amount that is not zero.` };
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
  return readRows(text).flatMap(({ line, cells }): PersonRow[] => {
    const found = cells ?? [];
    if (cells && (found.every((c) => c === "") || (line === 1 && found[0]?.toLowerCase() === "name"))) return [];
    const keys = Object.keys(PERSON_COLUMNS) as (keyof PersonText)[];
    const filled = Object.fromEntries(keys.map((key, at) => [key, found[at] ?? ""])) as PersonText;
    const values = { ...filled, joinedOn: filled.joinedOn || today };
    const wrong = (error: string) => [{ line, text: values, person: null, error }];
    if (!cells) return wrong("A quote (\") on this line is out of place.");
    if (found.length === 1 && /;/.test(found[0] ?? "")) return wrong("Separate the columns with commas, not semicolons.");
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
