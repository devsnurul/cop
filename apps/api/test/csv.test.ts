import { parseBankCsv, parsePeopleCsv } from "@cop/contracts";
import { describe, expect, it } from "vitest";

describe("bank statement file", () => {
  it("reads money in, money out, quotes and a heading", () => {
    expect(parseBankCsv('\uFEFFDate,Description,Amount\r\n2026-01-31,"Rent, ""January""","-12,500.50"\r\n\r\n2026-02-01,Deposit,100\r\n')).toEqual({
      lines: [
        { postedOn: "2026-01-31", description: 'Rent, "January"', amount: "-1250050" },
        { postedOn: "2026-02-01", description: "Deposit", amount: "10000" },
      ],
    });
  });
  it.each(["31/01/2026,Rent,100", "2026-02-30,Rent,100", "2026-01-31,Rent,0", "2026-01-31,Rent,1.234", "2026-01-31,Rent", "2026-01-31,Rent,1,500", ""])("refuses %j", (row) => {
    expect(parseBankCsv(row)).toHaveProperty("error");
  });
});

describe("member list file", () => {
  it("reads the columns in order, and fills in what may be missing", () => {
    const rows = parsePeopleCsv('\uFEFFName,Member number,Category\r\n"Karim, Abdul",7,Senior,2020-02-29,+8801700000000,a@example.com,1990-05-01,"Wife, 017"\r\n,,\r\nRina Akter\r\n', "2026-12-24");
    expect(rows.map((r) => [r.line, r.error])).toEqual([[2, null], [4, null]]);
    expect(rows.map((r) => r.person)).toEqual([
      { name: "Karim, Abdul", memberNo: "7", category: "Senior", joinedOn: "2020-02-29", phone: "+8801700000000", email: "a@example.com", bornOn: "1990-05-01", contact: "Wife, 017" },
      { name: "Rina Akter", memberNo: "", category: "", joinedOn: "2026-12-24", phone: "", email: "", bornOn: null, contact: "" },
    ]);
  });
  it.each([["R", "Name:"], ["Rina,1,,31/01/2020", "Joined on:"], ["Rina,1,,2020-01-31,,,1/2/2000", "Born on:"], ["Rina,1,,,,rina", "Email:"], ["Rina,1,,,,,,a,b", "This line"], ["Rina,a1\nKarim,A1", "Member number A1 is also on line 1."]])("says what is wrong with %j", (text, start) => {
    const last = parsePeopleCsv(text, "2026-12-24").at(-1);
    expect(last?.person).toBeNull();
    expect(last?.error?.startsWith(start)).toBe(true);
  });
});
