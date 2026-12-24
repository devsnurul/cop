import type { z } from "zod";
import { personImportSchema } from "./clubs";
import { parseTaka } from "./money";

export type BankLine = { postedOn: string; amount: string; description: string };

/** One row of a CSV or Excel file. `cells` is null when a quote on that line is out of place. */
export type SheetRow = { line: number; cells: string[] | null };
/** The text of a CSV file, or the rows of an Excel sheet. */
export type SheetFile = string | SheetRow[];

/** A line break inside quotes becomes a space. */
function readRows(text: string): SheetRow[] {
  const source = text.replace(/^\uFEFF/, "");
  const cell = /(?:[ \t]*"((?:[^"]|"")*)"[ \t]*|([^",\r\n]*))(,|\r?\n|$)/y;
  const rows: SheetRow[] = [];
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

/** Letters and digits only, so "Member No." and "member no" are the same heading. */
export const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
/** The heading of each column, then other names people use for it. */
export type Columns<K extends string> = Record<K, readonly [string, ...string[]]>;

/**
 * Puts the cells under their column. With a heading, the columns may be in any order, and lines above it, such as a title, are not read.
 * Without one, they must be in the order of `columns`. Empty lines are left out.
 */
export function arrange<K extends string>(file: SheetFile, columns: Columns<K>): { rows: { line: number; cells: Record<K, string> | null; error: string | null }[]; unused: string[] } {
  const all = (typeof file === "string" ? readRows(file) : file).filter(({ cells }) => cells?.some((c) => c !== "") ?? true);
  const keys = Object.keys(columns) as K[];
  const keyOf = (cell: string) => keys.find((key) => columns[key].some((name) => plain(name) === plain(cell)));
  const start = all.slice(0, 10).findIndex(({ cells }) => {
    const known = cells?.filter((c) => c !== "" && keyOf(c)).length ?? 0;
    return known > 1 || (known === 1 && cells?.filter((c) => c !== "").length === 1);
  });
  const head = start < 0 ? null : (all[start]?.cells ?? []);
  // The first of two columns with the same name counts, and the other is reported as not used.
  const places = head ? head.map((c, i) => (head.findIndex((other) => keyOf(other) === keyOf(c)) === i ? keyOf(c) : undefined)) : keys;
  const rows = all.slice(start + 1).map(({ line, cells }) => {
    if (!cells) return { line, cells: null, error: 'A quote (") on this line is out of place.' };
    if (cells.length === 1 && cells[0]?.includes(";")) return { line, cells: null, error: "Separate the columns with commas, not semicolons." };
    const found = Object.fromEntries(keys.map((key) => [key, cells[places.indexOf(key)] ?? ""])) as Record<K, string>;
    if (!cells.slice(places.length).some((c) => c !== "")) return { line, cells: found, error: null };
    return { line, cells: found, error: head ? "This line has more cells than the heading." : `This line has more than ${keys.length} columns.` };
  });
  return { rows, unused: head?.filter((c, i) => c !== "" && !places[i]) ?? [] };
}

/** A real day, written as 2026-01-31. */
export const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) && new Date(text).toISOString().startsWith(text);

const BANK_COLUMNS = {
  date: ["Date", "Transaction date", "Posted on"], description: ["Description", "Details", "Particulars", "Narration"], amount: ["Amount", "Amount (BDT)"],
} satisfies Columns<string>;

/** Reads the lines of a bank statement. Money out is negative. Every line must be right, so nothing is left out by accident. */
export function parseBankCsv(file: SheetFile): { lines: BankLine[]; unused: string[] } | { error: string } {
  const lines: BankLine[] = [];
  const { rows, unused } = arrange(file, BANK_COLUMNS);
  for (const { line, cells, error } of rows) {
    const money = cells?.amount ?? "";
    const amount = parseTaka(money.replace(/^-/, ""));
    if (line === 1 && cells && !/\d/.test(cells.date)) continue; // A heading in other words.
    if (error || !cells || !isDay(cells.date) || amount === null || amount === "0") return { error: `Line ${line} can't be read. Each line needs a date such as 2026-01-31, a description, and an amount that is not zero.` };
    lines.push({ postedOn: cells.date, description: cells.description, amount: money.startsWith("-") ? `-${amount}` : amount });
  }
  return lines.length > 0 ? { lines, unused } : { error: "There are no lines to add." };
}

const PERSON_COLUMNS = {
  name: ["Name", "Full name", "Member name"], memberNo: ["Member number", "Member no", "Member ID", "Number", "No"], category: ["Category", "Type"],
  joinedOn: ["Joined on", "Joined", "Joining date", "Date of joining"], phone: ["Phone", "Phone number", "Mobile", "Mobile number"], email: ["Email", "Email address"],
  bornOn: ["Born on", "Date of birth", "Birth date", "DOB"], contact: ["Contact", "Emergency contact", "Guardian"],
} satisfies Columns<string>;
type PersonText = Record<keyof typeof PERSON_COLUMNS, string>;
/** The heading of the sample file, which is also the order of the columns without a heading. */
export const PEOPLE_CSV_HEAD = Object.values(PERSON_COLUMNS).map(([name]) => name).join(",");
const personRow = personImportSchema.shape.people.element;
/** One line of a member list. `person` is null when `error` says what is wrong with it. */
export type PersonRow = { line: number; text: PersonText; person: z.output<typeof personRow> | null; error: string | null };

/** Reads a member list. Only the name must be filled in. Someone without a joining date joined `today`. */
export function parsePeopleCsv(file: SheetFile, today: string): { rows: PersonRow[]; unused: string[] } {
  const numbers = new Map<string, number>();
  const { rows, unused } = arrange(file, PERSON_COLUMNS);
  const read = rows.map(({ line, cells, error }): PersonRow => {
    const empty = Object.fromEntries(Object.keys(PERSON_COLUMNS).map((key) => [key, ""])) as PersonText;
    const text = cells ? { ...cells, joinedOn: cells.joinedOn || today } : empty;
    const wrong = (why: string) => ({ line, text, person: null, error: why });
    if (error) return wrong(error);
    const found = personRow.safeParse({ ...text, bornOn: text.bornOn || null });
    if (!found.success) {
      const [issue] = found.error.issues;
      const [label] = PERSON_COLUMNS[issue?.path[0] as keyof PersonText];
      return wrong(`${label}: ${label.endsWith(" on") ? "Write the date as 2026-01-31." : (issue?.message ?? "")}`);
    }
    const number = found.data.memberNo.toLowerCase();
    const before = numbers.get(number);
    if (number && before) return wrong(`Member number ${found.data.memberNo} is also on line ${before}.`);
    numbers.set(number, line);
    return { line, text, person: found.data, error: null };
  });
  return { rows: read, unused };
}
