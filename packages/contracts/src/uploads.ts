import { MAX_OPENING_LINES } from "./accounting";
import { parseUnits, type PAYMENT_METHODS } from "./capital";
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
export type UploadRow<T> = { line: number; shown: string[]; /** The other lines of the file that belong to it. */ more?: string[][]; value: T | null; error: string | null };
export type Upload<T> = { rows: UploadRow<T>[]; unused: string[] };

/** Excel keeps 15 digits of a number. It writes a longer one like 1.99012E+16, and the last digits are gone. */
const isDamaged = (text: string) => /^\d(\.\d+)?e\+\d{2}$/i.test(text);
const RETYPE = "Excel changed this long number. Format the column as Text, then type the number again.";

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
    if (isDamaged(cells.reference)) return wrong(`Reference: ${RETYPE}`);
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

const SHAREHOLDER_COLUMNS = {
  name: ["Legal name", "Name", "Full name", "Full legal name", "Shareholder"], kind: ["Kind", "Type", "Person or company"],
  identity: ["ID number", "National ID", "NID", "NID number", "Passport", "Passport number", "Registration number", "Identity number"], email: ["Member email", "Email", "Sign-in email"],
} satisfies Columns<string>;
export const SHAREHOLDER_UPLOAD_HEAD = Object.values(SHAREHOLDER_COLUMNS).map(([name]) => name);
const SHAREHOLDER_KINDS = { person: ["person", "individual"], entity: ["company", "group", "companyorgroup", "entity", "organization"] };
export type NewShareholder = { legalName: string; kind: "person" | "entity"; identityNumber: string; membershipId: string | null };
/** People and companies to register. An email links the record to a member who signs in here. */
export function parseShareholders(file: SheetFile, members: { id: string; email: string }[]): Upload<NewShareholder> {
  const { rows, unused } = arrange(file, SHAREHOLDER_COLUMNS);
  const seen = new Map<string, number>();
  const read = rows.map(({ line, cells, error }): UploadRow<NewShareholder> => {
    const shown = Object.keys(SHAREHOLDER_COLUMNS).map((key) => cells?.[key as keyof typeof SHAREHOLDER_COLUMNS] ?? "");
    const wrong = (why: string) => ({ line, shown, value: null, error: why });
    if (error || !cells) return wrong(error ?? "");
    const kind = (["person", "entity"] as const).find((k) => SHAREHOLDER_KINDS[k].includes(plain(cells.kind)));
    const member = cells.email ? members.find((m) => m.email.toLowerCase() === cells.email.toLowerCase()) : null;
    if (cells.name.length < 2 || cells.name.length > 200) return wrong("Legal name: Write 2 to 200 letters.");
    if (!kind) return wrong("Kind: Write person or company.");
    if (isDamaged(cells.identity)) return wrong(`ID number: ${RETYPE}`);
    if (cells.identity.length > 50) return wrong("ID number: It can have at most 50 letters and digits.");
    if (member === undefined) return wrong(`Member email: No active member signs in with ${cells.email}. Leave it empty for someone who does not sign in.`);
    for (const [column, value] of [["Legal name", cells.name], ["ID number", cells.identity], ["Member email", cells.email]] as const) {
      const key = `${column} ${plain(value)}`;
      const before = value && seen.get(key);
      if (before) return wrong(`${column}: Line ${before} has the same one.${column === "Legal name" ? " Register two people with one name by hand." : ""}`);
      if (value) seen.set(key, line);
    }
    return { line, shown, value: { legalName: cells.name, kind, identityNumber: cells.identity, membershipId: member?.id ?? null }, error: null };
  });
  return { rows: read, unused };
}

const ENTRY_COLUMNS = {
  entry: ["Entry", "Entry number", "Entry no", "Voucher", "Voucher number", "Voucher no"], date: ["Date", "Entry date"], description: ["Description", "Details", "Narration", "Particulars"],
  fund: ["Fund", "Fund name", "Belongs to"], account: ["Account", "Account code"], debit: ["Debit", "Debit (BDT)", "Dr"], credit: ["Credit", "Credit (BDT)", "Cr"],
} satisfies Columns<string>;
export const ENTRY_UPLOAD_HEAD = Object.values(ENTRY_COLUMNS).map(([name]) => name);
type EntryCells = Record<keyof typeof ENTRY_COLUMNS, string>;
export type NewEntry = { date: string; description: string; amount: string; lines: { accountId: string; poolId: string | null; debit: string | null; credit: string | null }[] };
/** Accounting entries. Lines with the same entry number are one entry. Its date, description and fund can stand on one of its lines only. */
export function parseEntries(file: SheetFile, accounts: { id: string; code: string; name: string; control: boolean }[], funds: { id: string; name: string }[]): Upload<NewEntry> {
  const { rows, unused } = arrange(file, ENTRY_COLUMNS);
  const groups = new Map<string, typeof rows>();
  // A line without a number stays on its own, so it is reported and never joins another entry.
  for (const row of rows) {
    const number = row.cells?.entry.toLowerCase() || `line ${row.line}`;
    groups.set(number, [...(groups.get(number) ?? []), row]);
  }
  const seen = new Map<string, number>();
  const read = [...groups.values()].map((group): UploadRow<NewEntry> => {
    const [shown = [], ...more] = group.map(({ cells }) => Object.keys(ENTRY_COLUMNS).map((key) => cells?.[key as keyof EntryCells] ?? ""));
    const first = group[0]?.line ?? 0;
    const wrong = (why: string, line = first) => ({ line, shown, more, value: null, error: why });
    const lines: NewEntry["lines"] = [];
    const said = { date: "", description: "", fund: "" };
    let [debits, credits] = [0n, 0n];
    for (const { line, cells, error } of group) {
      if (error || !cells) return wrong(error ?? "", line);
      if (!cells.entry) return wrong("Entry: Give every line the number of its entry, such as 1.", line);
      for (const key of ["date", "description", "fund"] as const) {
        if (cells[key] && said[key] && cells[key] !== said[key]) return wrong(`${ENTRY_COLUMNS[key][0]}: Entry ${cells.entry} has two different ones.`, line);
        said[key] ||= cells[key];
      }
      const [account, another] = accounts.filter((a) => [a.code, a.name, `${a.code} ${a.name}`].some((name) => plain(name) === plain(cells.account)));
      if (!account || another) return wrong(cells.account ? `Account: Nothing is called "${cells.account}". Use a code or a name from the Accounts tab.` : "Account: Fill it in.", line);
      if (account.control) return wrong(`Account: ${account.code} ${account.name} follows other records, such as payments. It can't be changed by hand.`, line);
      const [debit, credit] = [parseTaka(cells.debit || "0"), parseTaka(cells.credit || "0")];
      if (debit === null || credit === null) return wrong(`${debit === null ? "Debit" : "Credit"}: Write it as 5000 or 1,250.50.`, line);
      if ((debit === "0") === (credit === "0")) return wrong("Each line has a debit or a credit, not both.", line);
      debits += BigInt(debit);
      credits += BigInt(credit);
      lines.push({ accountId: account.id, poolId: null, debit: debit === "0" ? null : debit, credit: credit === "0" ? null : credit });
    }
    if (!isDay(said.date)) return wrong("Date: Write the date as 2026-01-31.");
    if (said.description.length < 3 || said.description.length > 500) return wrong("Description: Say what the entry is for, in 3 to 500 letters.");
    const [fund, sameName] = said.fund ? funds.filter((f) => plain(f.name) === plain(said.fund)) : [];
    if (said.fund && (!fund || sameName)) return wrong(`Fund: ${funds.length > 0 ? `Use one of these, or leave it empty: ${funds.map((f) => f.name).join(", ")}.` : "Leave it empty. There is no fund you can choose."}`);
    if (lines.length < 2 || lines.length > 100) return wrong("An entry needs 2 to 100 lines. Give all lines of one entry the same number.");
    if (debits !== credits) return wrong(`Debits are ৳${formatTaka(String(debits))} and credits are ৳${formatTaka(String(credits))}. They must be equal.`);
    const key = `${said.date} ${debits} ${said.description.toLowerCase()}`;
    const before = seen.get(key);
    if (before) return wrong(`The entry on line ${before} has the same date, description and total. If this is another one, change its description.`);
    seen.set(key, first);
    return { line: first, shown, more, value: { date: said.date, description: said.description, amount: String(debits), lines: lines.map((l) => ({ ...l, poolId: fund?.id ?? null })) }, error: null };
  });
  return { rows: read, unused };
}

const OPENING_COLUMNS = {
  fund: ["Fund", "Fund name", "Belongs to"], date: ["Date", "Balance date"], account: ["Account", "Account code"], shareholder: ["Shareholder", "Legal name"], investment: ["Investment", "Investment name"],
  units: ["Units"], debit: ["Debit", "Debit (BDT)", "Dr"], credit: ["Credit", "Credit (BDT)", "Cr"],
} satisfies Columns<string>;
export const OPENING_UPLOAD_HEAD = Object.values(OPENING_COLUMNS).map(([name]) => name);
/** The accounts that need a name beside them. The others that follow records can't be brought in, and this says what to do instead. */
export const CAPITAL_CODE = "3000";
export const COST_CODE = "1500";
export const NOT_FROM_OLD_BOOKS: Record<string, string> = {
  "1590": "Leave it and 3200 out. Bring in the cost, then record a valuation of the investment.", "3200": "Leave it and 1590 out. Bring in the cost, then record a valuation of the investment.",
  "2100": "Add this money to the capital of the shareholder.", "2200": "Pay it before you change over, or use 2000 Accounts payable.",
  "3300": "Add it to 3100 Retained earnings.", "4200": "Add fees of the past to 3100 Retained earnings.",
};
export type OpeningBalances = {
  poolId: string | null; date: string; amount: string;
  lines: { accountId: string; shareholderId: string | null; investmentId: string | null; units: string | null; debit: string | null; credit: string | null }[];
};
type Named = { id: string; name: string };
/** The balances of old books. All lines of one fund belong together, and so do those without a fund. A date on the first line counts for all that have none. */
export function parseOpening(file: SheetFile, today: string, known: {
  accounts: { id: string; code: string; name: string; control: boolean }[]; funds: (Named & { ownershipMode: "fixed" | "dynamic" })[]; shareholders: Named[]; investments: (Named & { poolId: string })[];
}): Upload<OpeningBalances> {
  const { rows, unused } = arrange(file, OPENING_COLUMNS);
  const anyDate = rows.find((r) => r.cells?.date)?.cells?.date ?? "";
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const [debit, credit] = [parseTaka(row.cells?.debit || "0"), parseTaka(row.cells?.credit || "0")];
    if (!row.error && debit === "0" && credit === "0") continue; // Old books list accounts without a balance too.
    const fund = plain(row.cells?.fund ?? "");
    groups.set(fund, [...(groups.get(fund) ?? []), row]);
  }
  const read = [...groups.values()].map((group): UploadRow<OpeningBalances> => {
    const [shown = [], ...more] = group.map(({ cells }) => Object.keys(OPENING_COLUMNS).map((key) => cells?.[key as keyof typeof OPENING_COLUMNS] ?? ""));
    const first = group[0]?.line ?? 0;
    const wrong = (why: string, line = first) => ({ line, shown, more, value: null, error: why });
    const fundName = group[0]?.cells?.fund ?? "";
    const [fund, sameName] = fundName ? known.funds.filter((f) => plain(f.name) === plain(fundName)) : [];
    if (fundName && (!fund || sameName)) return wrong(`Fund: ${known.funds.length > 0 ? `Use one of these, or leave it empty for the organization itself: ${known.funds.map((f) => f.name).join(", ")}.` : "Leave it empty, or open the fund first."}`);
    const lines: OpeningBalances["lines"] = [];
    let date = "";
    let [debits, credits] = [0n, 0n];
    for (const { line, cells, error } of group) {
      if (error || !cells) return wrong(error ?? "", line);
      if (cells.date && date && cells.date !== date) return wrong("Date: All balances of one fund need the same date.", line);
      date ||= cells.date;
      const [account, another] = known.accounts.filter((a) => [a.code, a.name, `${a.code} ${a.name}`].some((name) => plain(name) === plain(cells.account)));
      if (!account || another) return wrong(cells.account ? `Account: Nothing is called "${cells.account}". Use a code or a name from the Accounts tab, or add the account there first.` : "Account: Fill it in.", line);
      const [isCapital, isCost] = [account.code === CAPITAL_CODE, account.code === COST_CODE];
      const title = `${account.code} ${account.name}`;
      if (account.control && !isCapital && !isCost) return wrong(`Account: ${title} can't be brought in. ${NOT_FROM_OLD_BOOKS[account.code] ?? "Its records start here."}`, line);
      if ((isCapital || isCost) && !fund) return wrong(`Fund: ${title} belongs to a fund. Fill in which one.`, line);
      const [debit, credit] = [parseTaka(cells.debit || "0"), parseTaka(cells.credit || "0")];
      if (debit === null || credit === null) return wrong(`${debit === null ? "Debit" : "Credit"}: Write it as 5000 or 1,250.50.`, line);
      if (debit !== "0" && credit !== "0") return wrong("Each line has a debit or a credit, not both.", line);
      if (isCapital && credit === "0") return wrong(`Credit: ${title} is always a credit.`, line);
      if (isCost && debit === "0") return wrong(`Debit: ${title} is always a debit.`, line);

      const [holder, namesake] = isCapital ? known.shareholders.filter((s) => plain(s.name) === plain(cells.shareholder)) : [];
      if (cells.shareholder && !isCapital) return wrong(`Shareholder: Only ${CAPITAL_CODE} Shareholder capital has one.`, line);
      if (isCapital && !holder) return wrong(cells.shareholder ? `Shareholder: Nobody active is called "${cells.shareholder}".` : "Shareholder: Fill in whose capital this is.", line);
      if (namesake) return wrong(`Shareholder: Two people are called ${namesake.name}, so a file can't tell them apart.`, line);
      if (holder && lines.some((l) => l.shareholderId === holder.id)) return wrong(`Shareholder: ${holder.name} is here twice. Add the amounts together.`, line);

      const [investment, sameInvestment] = isCost ? known.investments.filter((i) => i.poolId === fund?.id && plain(i.name) === plain(cells.investment)) : [];
      if (cells.investment && !isCost) return wrong(`Investment: Only ${COST_CODE} Investments at cost has one.`, line);
      if (isCost && (!investment || sameInvestment)) return wrong(`Investment: Write the name of one investment in ${fund?.name ?? "this fund"}. Add it there first if it is missing.`, line);

      const units = cells.units ? parseUnits(cells.units) : null;
      if (cells.units && !isCapital) return wrong(`Units: Only ${CAPITAL_CODE} Shareholder capital has units.`, line);
      if (cells.units && (units === null || units === "0")) return wrong("Units: Write a number above zero, such as 1500 or 12.5.", line);
      debits += BigInt(debit);
      credits += BigInt(credit);
      lines.push({ accountId: account.id, shareholderId: holder?.id ?? null, investmentId: investment?.id ?? null, units, debit: debit === "0" ? null : debit, credit: credit === "0" ? null : credit });
    }
    date ||= anyDate;
    if (!isDay(date)) return wrong("Date: Write the date of these balances on the first line, as 2026-01-31.");
    if (date > today) return wrong("Date: This day is in the future.");
    const owners = lines.filter((l) => l.shareholderId);
    if (fund && owners.length === 0) return wrong(`Shareholder: Add a line of ${CAPITAL_CODE} Shareholder capital for each person who owns a part of ${fund.name}.`);
    const given = owners.filter((l) => l.units).length;
    if (given < owners.length && fund?.ownershipMode === "fixed") return wrong(`Units: ${fund.name} has fixed shares, so every shareholder needs a number of units.`);
    if (given > 0 && given < owners.length) return wrong("Units: Fill them in for every shareholder of this fund, or for nobody.");
    if (lines.length < 2 || lines.length > MAX_OPENING_LINES) return wrong(`The balances of one fund, or of the organization itself, need 2 to ${MAX_OPENING_LINES} lines.`);
    if (debits !== credits) return wrong(`${fund?.name ?? "The organization itself"}: Debits are ৳${formatTaka(String(debits))} and credits are ৳${formatTaka(String(credits))}. They must be equal.`);
    return { line: first, shown, more, value: { poolId: fund?.id ?? null, date, amount: String(debits), lines }, error: null };
  });
  return { rows: read, unused };
}
