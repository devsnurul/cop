import { parseBankCsv } from "@cop/contracts";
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
