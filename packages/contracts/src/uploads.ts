import type { PAYMENT_METHODS } from "./capital";
import { MAX_FEE } from "./clubs";
import { arrange, isDay, plain, type Columns, type SheetFile } from "./csv";
import { formatTaka, parseTaka } from "./money";

/** Each line becomes a request that a second person approves, so one file stays small enough to check. */
export const MAX_MONEY_LINES = 100;

type Method = (typeof PAYMENT_METHODS)[number];
const METHOD_WORDS: Record<Method, string[]> = {
  bank_transfer: ["banktransfer", "bank", "transfer"], cheque: ["cheque", "check"], cash: ["cash"], other: ["other", "bkash", "nagad", "rocket", "mobilebanking", "card"],
};
const PAID = {
  amount: ["Amount", "Amount (BDT)", "Taka"], date: ["Date", "Paid on", "Received on", "Payment date"], method: ["How", "Method", "Payment method"],
  reference: ["Reference", "Ref", "Transaction ID", "TrxID", "Receipt number"],
} satisfies Columns<string>;
type Paid = { amount: string; date: string; method: Method; reference: string };

/** `value` is null when `error` says what is wrong. `shown` is what the file says, for the person to check. */
export type UploadRow<T> = { line: number; shown: string[]; value: T | null; error: string | null };
export type Upload<T> = { rows: UploadRow<T>[]; unused: string[] };

/** `make` adds what is special about this kind of money, or gives back a sentence about what is wrong. */
function readMoney<K extends string, T>(file: SheetFile, own: Columns<K>, today: string, make: (cells: Record<K, string>, paid: Paid) => T | string): Upload<Paid & T> {
  const columns = { ...own, ...PAID } as Columns<K | keyof typeof PAID>;
  const references = new Map<string, number>();
  const { rows, unused } = arrange(file, columns);
  const read = rows.map(({ line, cells, error }): UploadRow<Paid & T> => {
    const shown = Object.keys(columns).map((key) => cells?.[key as K] ?? "");
    const wrong = (why: string) => ({ line, shown, value: null, error: why });
    if (error || !cells) return wrong(error ?? "");
    const amount = parseTaka(cells.amount);
    const method = (Object.keys(METHOD_WORDS) as Method[]).find((m) => METHOD_WORDS[m].includes(plain(cells.method)));
    if (amount === null || amount === "0") return wrong("Amount: Write it as 5000 or 1,250.50.");
    if (!isDay(cells.date)) return wrong("Date: Write the date as 2026-01-31.");
    if (cells.date > today) return wrong("Date: This day is in the future.");
    if (!method) return wrong("How: Write bank transfer, cheque, cash, bKash, Nagad or other.");
    if (cells.reference.length < 2 || cells.reference.length > 100) return wrong("Reference: Enter the bank or receipt reference.");
    const paid = { amount, date: cells.date, method, reference: cells.reference };
    const made = make(cells, paid);
    if (typeof made === "string") return wrong(made);
    const key = `${method} ${cells.reference.toLowerCase()}`;
    const before = references.get(key);
    if (before) return wrong(`Reference: Line ${before} has the same one. If one transfer paid for several people, add the person's name after it.`);
    references.set(key, line);
    return { line, shown, value: { ...paid, ...made }, error: null };
  });
  return { rows: read, unused };
}

const headOf = (own: Columns<string>) => Object.values({ ...own, ...PAID }).map(([name]) => name);

const FEE_COLUMNS = { memberNo: ["Member number", "Member no", "Member ID", "Number", "No"], name: ["Name", "Full name", "Member name"] } satisfies Columns<string>;
export const FEE_UPLOAD_HEAD = headOf(FEE_COLUMNS);
/** Fees that members paid. The member number finds the person. A name, when there is one, must be theirs. */
export const parseFeePayments = (file: SheetFile, today: string, people: { id: string; name: string; memberNo: string }[]) =>
  readMoney(file, FEE_COLUMNS, today, ({ memberNo, name }, { amount }) => {
    const person = people.find((p) => p.memberNo.toLowerCase() === memberNo.toLowerCase());
    if (!person) return memberNo ? `Member number: Nobody has the number ${memberNo}.` : "Member number: Fill it in.";
    if (name && plain(name) !== plain(person.name)) return `Name: Number ${memberNo} is ${person.name}, not ${name}.`;
    if (BigInt(amount) > BigInt(MAX_FEE)) return "Amount: A fee can be at most one crore taka (1,00,00,000).";
    return { personId: person.id, personName: person.name };
  });

const CLUB_COLUMNS = { kind: ["Kind", "Type", "Income or spending"], account: ["Account", "Account code"], description: ["Description", "Details", "What for"] } satisfies Columns<string>;
export const CLUB_UPLOAD_HEAD = headOf(CLUB_COLUMNS);
const KIND_WORDS = { income: ["income", "in", "received"], spending: ["spending", "expense", "out", "spent", "cost"] };
/** Other income and spending. An account is found by its number or its name. */
export const parseClubMoney = (file: SheetFile, today: string, accounts: { id: string; code: string; name: string; type: string; control: boolean }[]) =>
  readMoney(file, CLUB_COLUMNS, today, (cells) => {
    const kind = (["income", "spending"] as const).find((k) => KIND_WORDS[k].includes(plain(cells.kind)));
    if (!kind) return "Kind: Write income or spending.";
    const usable = accounts.filter((a) => a.type === (kind === "income" ? "income" : "expense") && !a.control);
    const [account, another] = usable.filter((a) => [a.code, a.name, `${a.code} ${a.name}`].some((name) => plain(name) === plain(cells.account)));
    if (!account || another) return `Account: Use one of these: ${usable.map((a) => `${a.code} ${a.name}`).join(", ")}.`;
    if (cells.description.length < 3 || cells.description.length > 200) return "Description: Say what it was for, in 3 to 200 letters.";
    return { kind, accountId: account.id, description: cells.description };
  });

const CONTRIBUTION_COLUMNS = { shareholder: ["Shareholder", "Name", "Legal name"], fund: ["Fund", "Fund name", "Investment"] } satisfies Columns<string>;
export const CONTRIBUTION_UPLOAD_HEAD = headOf(CONTRIBUTION_COLUMNS);
type Owed = { id: string; poolId: string; shareholderId: string; outstanding: string; dueDate: string; cancelled: boolean };
/** Money that shareholders paid into a fund. It counts towards the oldest amount they still owe there that it fits in. */
export function parseContributions(file: SheetFile, today: string, shareholders: { id: string; name: string }[], funds: { id: string; name: string }[], commitments: Owed[]) {
  const open = commitments.filter((c) => !c.cancelled && c.outstanding !== "0").sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((c) => ({ ...c, left: BigInt(c.outstanding) }));
  return readMoney(file, CONTRIBUTION_COLUMNS, today, (cells, { amount }) => {
    const [who, namesake] = shareholders.filter((p) => plain(p.name) === plain(cells.shareholder));
    if (!who) return `Shareholder: Nobody active is called "${cells.shareholder}".`;
    if (namesake) return `Shareholder: Two people are called ${who.name}. Report this one by hand.`;
    const [fund, sameName] = cells.fund ? funds.filter((f) => plain(f.name) === plain(cells.fund)) : funds;
    if (!fund || sameName) return `Fund: Use one of these: ${funds.map((f) => f.name).join(", ")}.`;
    const owed = open.filter((c) => c.poolId === fund.id && c.shareholderId === who.id && c.left > 0n);
    const fits = owed.find((c) => c.left >= BigInt(amount));
    if (owed.length > 0 && !fits) return `Amount: ${who.name} still owes ৳${formatTaka(String(owed[0]?.left))} here. Put that on one line, and the rest on another with its own reference.`;
    if (fits) fits.left -= BigInt(amount);
    return { poolId: fund.id, shareholderId: who.id, commitmentId: fits?.id ?? null };
  });
}
