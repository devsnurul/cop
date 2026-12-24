import { parseBankCsv, parseClubMoney, parseContributions, parseEntries, parseFeePayments, parsePeopleCsv, parseShareholders } from "@cop/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { notify } from "../src/modules/notifications/service";
import { env } from "cloudflare:workers";
import { all } from "./client";
import { day, openFund, taka } from "./fund";

const TODAY = "2026-12-24";

describe("headings", () => {
  it("finds the columns by name in any order, below a title, and says which are not used", () => {
    const { rows, unused } = parsePeopleCsv([
      { line: 1, cells: ["Dhanmondi Club, 2026", "", "", ""] }, { line: 3, cells: ["Mobile", "MEMBER NO.", "Address", "Full name"] }, { line: 4, cells: ["017", "7", "Road 2", "Rina Akter"] },
    ], TODAY);
    expect(unused).toEqual(["Address"]);
    expect(rows).toMatchObject([{ line: 4, error: null, person: { name: "Rina Akter", memberNo: "7", phone: "017", contact: "" } }]);
    expect(parseBankCsv("Amount,Particulars,Date\n-50,Charge,2026-01-31")).toEqual({ lines: [{ postedOn: "2026-01-31", description: "Charge", amount: "-5000" }], unused: [] });
  });
  it("does not lose a cell outside the heading, or a second column with the same name", () => {
    expect(parsePeopleCsv("Name,Phone\nRina,017,018", TODAY).rows[0]?.error).toContain("more cells than the heading");
    expect(parsePeopleCsv("Name,Phone,Mobile\nRina,017,018", TODAY)).toMatchObject({ unused: ["Mobile"], rows: [{ person: { phone: "017" } }] });
  });
});

describe("money files", () => {
  const people = [{ id: "p1", name: "Rahim Uddin", memberNo: "M-1" }, { id: "p2", name: "Karim", memberNo: "2" }];
  const fees = (line: string) => parseFeePayments(`Member number,Name,Amount,Date,How,Reference\n${line}`, TODAY, people).rows;
  it("reads fee payments and finds the member", () => {
    expect(fees('m-1,rahim uddin,"1,250.50",2026-12-24,bKash,TRX1\n2,,500,2026-12-01,Bank,TRX1')).toMatchObject([
      { error: null, value: { personId: "p1", amount: "125050", date: TODAY, method: "other", reference: "TRX1" } }, { error: null, value: { personId: "p2", amount: "50000", method: "bank_transfer" } },
    ]);
  });
  it.each([
    ["9,,500,2026-12-01,Cash,R-1", "Member number: Nobody"], [",Karim,500,2026-12-01,Cash,R-1", "Member number: Fill"], ["2,Rahim,500,2026-12-01,Cash,R-1", "Name: Number 2 is Karim"],
    ["2,,0,2026-12-01,Cash,R-1", "Amount"], ["2,,-5,2026-12-01,Cash,R-1", "Amount"], ["2,,1.234,2026-12-01,Cash,R-1", "Amount"], ["2,,10000000.01,2026-12-01,Cash,R-1", "Amount: A fee"],
    ["2,,500,01/12/2026,Cash,R-1", "Date: Write"], ["2,,500,2026-12-25,Cash,R-1", "Date: This day"], ["2,,500,2026-12-01,Gold,R-1", "How"], ["2,,500,2026-12-01,Cash,", "Reference"], ["2,,500,2026-12-01,Cash,1.23457E+17", "Reference: Excel"],
    ["2,,500,2026-12-01,Cash,R-1\nM-1,,500,2026-12-01,cash,r-1", "Reference: Line 2"],
  ])("refuses %j", (line, start) => {
    const last = fees(line).at(-1);
    expect(last?.value).toBeNull();
    expect(last?.error?.startsWith(start), last?.error ?? "").toBe(true);
  });

  const accounts = [
    { id: "a1", code: "4300", name: "Donations", type: "income", control: false }, { id: "a2", code: "5300", name: "Rent", type: "expense", control: false }, { id: "a3", code: "4200", name: "Membership fees", type: "income", control: true },
  ];
  it("reads income and spending, and never uses an account that follows other records", () => {
    const read = (line: string) => parseClubMoney(`Kind,Account,Description,Amount,Date,How,Reference\n${line},100,2026-12-01,Cash,R-1`, TODAY, accounts).rows[0];
    expect(read("Income,donations,A sponsor")?.value).toMatchObject({ kind: "income", accountId: "a1", description: "A sponsor", amount: "10000" });
    expect(read("Expense,5300,Hall")?.value).toMatchObject({ kind: "spending", accountId: "a2" });
    for (const [line, start] of [["Gift,4300,A sponsor", "Kind"], ["Income,5300,A sponsor", "Account"], ["Income,4200,A sponsor", "Account"], ["Income,,A sponsor", "Account"], ["Income,4300,x", "Description"]]) expect(read(line as string)?.error).toMatch(new RegExp(`^${start}`));
  });

  it("puts contributions on what is still owed, the oldest first", () => {
    const owed = { poolId: "f1", shareholderId: "s1", cancelled: false };
    const read = (lines: string, funds = [{ id: "f1", name: "Main fund" }]) =>
      parseContributions(`Shareholder,Fund,Amount,Date,How,Reference\n${lines}`, TODAY, [{ id: "s1", name: "Rahim" }, { id: "s2", name: "Karim" }, { id: "s3", name: "karim" }, { id: "s4", name: "Rina" }], funds, [
        { ...owed, id: "late", outstanding: "50000", dueDate: "2026-05-01" }, { ...owed, id: "early", outstanding: "30000", dueDate: "2026-01-01" }, { ...owed, id: "gone", outstanding: "90000", dueDate: "2025-01-01", cancelled: true },
      ]).rows.map((r) => r.value?.commitmentId ?? r.error);
    expect(read("Rahim,,300,2026-12-01,Cash,R-1\nRahim,main fund,500,2026-12-01,Cash,R-2\nRahim,,1,2026-12-01,Cash,R-3\nRina,,7,2026-12-01,Cash,R-4")).toEqual(["early", "late", null, null]);
    expect(read("Rahim,,600,2026-12-01,Cash,R-1")[0]).toContain("still owes ৳300.00");
    expect(read("Karim,,600,2026-12-01,Cash,R-1")[0]).toContain("Two people");
    expect(read("Nobody,,600,2026-12-01,Cash,R-1")[0]).toContain("Nobody active");
    expect(read("Rina,,600,2026-12-01,Cash,R-1", [{ id: "f1", name: "A" }, { id: "f2", name: "B" }])[0]).toContain("Use one of these: A, B");
  });
});

describe("the same file twice", () => {
  let f: Awaited<ReturnType<typeof openFund>>;
  beforeEach(async () => {
    f = await openFund();
  });

  it("refuses a reference that already waits, until that request is withdrawn", async () => {
    const accountId = (await f.o.list(f.approver, "/accounting/accounts")).find((a) => a.code === "4300")?.id;
    const body = { kind: "income", accountId, amount: taka(300), date: day(), method: "cash", reference: "Up-1", description: "Donation" };
    const first = await f.send(f.asker, "/club-money", body);
    expect(first.status).toBe(200);
    expect((await f.send(f.asker, "/club-money", { ...body, reference: "UP-1" })).code).toBe("ALREADY_WAITING");
    expect((await f.send(f.asker, "/club-money", { ...body, method: "cheque" })).status).toBe(200);
    expect((await f.asker.client.post(`${f.o.root}/approvals/${String(first.data.id)}/cancel`)).status).toBe(200);
    expect((await f.send(f.asker, "/club-money", body)).status).toBe(200);
  });

  it("gives one unread notice an hour for the same words", async () => {
    const [user] = await all("SELECT user_id FROM memberships WHERE org_id = ? LIMIT 1", f.o.org);
    const send = (messageId: string, title = "Same words") => notify(env, { messageId, orgId: f.o.org, kind: "approval_needed", title, path: "/x" }, [String(user?.user_id)]);
    const count = async () => (await all("SELECT id FROM notifications WHERE org_id = ? AND path = '/x'", f.o.org)).length;
    await send("m1");
    await send("m2");
    expect(await count()).toBe(1);
    await send("m3", "Other words");
    expect(await count()).toBe(2);
    await env.DB.prepare("UPDATE notifications SET read_at = 1 WHERE org_id = ?").bind(f.o.org).run();
    await send("m4");
    expect(await count()).toBe(3);
  });
});

describe("shareholder files", () => {
  const read = (lines: string) => parseShareholders(`Legal name,Kind,ID number,Member email\n${lines}`, [{ id: "m1", email: "rina@example.com" }]).rows;
  it("keeps an ID that only looks like a long number", () => expect(read("Rina,person,9E40512345,")[0]?.value?.identityNumber).toBe("9E40512345"));
  it("reads people and companies, and links a member", () => {
    expect(read("Rina Akter,Person,19901234567890123,RINA@example.com\nMeghna Ltd,company,,").map((r) => r.value)).toEqual([
      { legalName: "Rina Akter", kind: "person", identityNumber: "19901234567890123", membershipId: "m1" }, { legalName: "Meghna Ltd", kind: "entity", identityNumber: "", membershipId: null },
    ]);
  });
  it.each([
    ["R,person,,", "Legal name: Write"], ["Rina,,,", "Kind"], ["Rina,person,1.99012E+16,", "ID number: Excel"], ["Rina,person,,no@example.com", "Member email: No active"],
    ["Rina,person,,\nrina,person,,", "Legal name: Line 2"], ["Rina,person,A-1,\nKarim,person,a1,", "ID number: Line 2"], ["Rina,person,,rina@example.com\nKarim,person,,rina@example.com", "Member email: Line 2"],
  ])("refuses %j", (lines, start) => {
    const last = read(lines).at(-1);
    expect(last?.value).toBeNull();
    expect(last?.error?.startsWith(start), last?.error ?? "").toBe(true);
  });
});

describe("entry files", () => {
  const accounts = [{ id: "bank", code: "1010", name: "Bank", control: false }, { id: "rent", code: "5100", name: "Rent", control: false }, { id: "fees", code: "4200", name: "Fees", control: true }];
  const read = (lines: string) => parseEntries(`Entry,Date,Description,Fund,Account,Debit,Credit\n${lines}`, accounts, [{ id: "f1", name: "Main fund" }]).rows;
  it("joins the lines with one number into one entry", () => {
    const rows = read('1,2026-12-01,Office rent,,5100,"1,000.50",\n2,2026-12-02,Hall,main fund,rent,300,0\n1,,,,Bank,,1000.5\n2,2026-12-02,,,1010,,300');
    expect(rows.map((r) => [r.line, r.error, r.more?.length])).toEqual([[2, null, 1], [3, null, 1]]);
    expect(rows[0]?.value).toEqual({ date: "2026-12-01", description: "Office rent", amount: "100050", lines: [{ accountId: "rent", poolId: null, debit: "100050", credit: null }, { accountId: "bank", poolId: null, debit: null, credit: "100050" }] });
    expect(rows[1]?.value?.lines.map((l) => l.poolId)).toEqual(["f1", "f1"]);
  });
  const good = "1,2026-12-01,Rent,,5100,100,\n";
  it.each([
    [`${good}1,,,,1010,,99`, 2, "Debits are ৳100.00 and credits are ৳99.00"], [good, 2, "An entry needs"], [`${good},,,,1010,,100`, 3, "Entry"], [`${good}1,2026-12-02,,,1010,,100`, 3, "Date: Entry 1"],
    [`${good}1,,,,4200,,100`, 3, "Account: 4200"], [`${good}1,,,,9999,,100`, 3, "Account: Nothing"], [`${good}1,,,,1010,100,100`, 3, "Each line"], [`${good}1,,,,1010,,`, 3, "Each line"], [`${good}1,,,,1010,,-100`, 3, "Credit"],
    [`${good}1,,,Other,1010,,100`, 2, "Fund: Use"], ["1,01/12/2026,Rent,,5100,100,\n1,,,,1010,,100", 2, "Date: Write"], [`${good}1,,,,1010,,100\n2,2026-12-01,RENT,,5100,100,\n2,,,,1010,,100`, 4, "The entry on line 2"],
  ])("refuses %j", (lines, line, start) => {
    const wrong = read(lines).filter((r) => r.error);
    expect(wrong.at(-1)?.line).toBe(line);
    expect(wrong.at(-1)?.error?.startsWith(start), wrong.at(-1)?.error ?? "").toBe(true);
  });
});
