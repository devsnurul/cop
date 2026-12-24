import { describe, expect, it } from "vitest";
import type { Feature, Permission, Rule } from "@cop/contracts";
import { partsOf, placeOf, readRules, tabsFor } from "../src/lib/access";
import { groupWhole } from "../src/lib/intl";
import { fraction, isWholeSplit, otherMoney, percent, taka } from "../src/lib/money";

describe("money", () => {
  it("groups like Bangladesh, the same as the browser does", () => {
    const browser = new Intl.NumberFormat("en-IN");
    for (const n of ["0", "7", "999", "1000", "99999", "100000", "1234567", "12345678", "9007199254740993", "-1234567"]) {
      // A number here, because the app replaces the BigInt case.
      if (Math.abs(Number(n)) < Number.MAX_SAFE_INTEGER) expect(groupWhole(BigInt(n))).toBe(browser.format(Number(n)));
    }
    expect(groupWhole(9007199254740993n)).toBe("9,00,71,99,25,47,40,993");
  });
  it("never loses a poisha", () => {
    expect(taka("900719925474099301")).toBe("৳9,00,71,99,25,47,40,993.01");
    expect(taka("123456789")).toBe("৳12,34,567.89");
    expect(taka("-5")).toBe("-৳0.05");
    expect(taka(0n)).toBe(taka("0"));
  });
  it("cuts shares, so they never add up to more than the whole", () => {
    expect([percent("1", "3"), percent("2", "3"), percent("-1", "3"), percent("5", "0")]).toEqual(["33.33%", "66.66%", "-33.33%", "0.00%"]);
    expect([fraction("5", "0"), fraction("9", "3"), fraction("-1", "3"), fraction("1", "4")]).toEqual([0, 1, 0, 0.25]);
  });
  it("knows when a profit split is not complete", () => {
    const [lines, payload] = [[{ gross: "999999" }, { gross: "1" }], { people: 2, declared: "1000000" }];
    expect(isWholeSplit(lines, payload)).toBe(true);
    expect([isWholeSplit(lines.slice(0, 1), payload), isWholeSplit([], payload), isWholeSplit(lines, {}), isWholeSplit(lines, { ...payload, declared: "1000001" })]).toEqual([false, false, false, false]);
  });
  it("warns when a fee already has other money", () => {
    const fees = [{ id: "a", paid: "0", waiting: "500" }, { id: "b", paid: "100", waiting: "500" }, { id: "c", paid: "0", waiting: "900" }];
    expect(otherMoney(fees.map((f) => ({ dueId: f.id, amount: "500" })), fees)).toEqual([{ dueId: "b", paid: "100", waiting: "0" }, { dueId: "c", paid: "0", waiting: "400" }]);
  });
});

const rule = (permission: Permission, ownOnly = false): Rule => ({ permission, effect: "allow", scopeType: "organization", scopeId: null, conditions: ownOnly ? { ownOnly } : {} }) as Rule;
const tabs = (features: Feature[], ...rules: Rule[]) => tabsFor(partsOf(features, readRules(rules))).map((t) => t.label);

describe("what someone sees", () => {
  it("follows the features and the permissions", () => {
    expect(tabs(["people", "investing", "events"])).toEqual(["Home", "Approvals"]);
    expect(tabs([], rule("club_money.read"), rule("fund.read"), rule("event.read"))).toEqual(["Home", "Approvals"]);
    expect(tabs(["people", "events"], rule("club_money.read"), rule("person.read"), rule("event.read"))).toEqual(["Home", "Approvals", "Fees", "Events", "People"]);
    expect(tabs(["people", "events"], rule("club_money.read", true), rule("person.read", true), rule("event.read"))).toEqual(["Home", "Approvals", "My fees", "Events", "My record"]);
    expect(tabs(["investing"], rule("fund.read"), rule("member.read"))).toEqual(["Home", "Approvals", "Money", "People"]);
  });
  it("opens notifications in the app only when it has the page", () => {
    expect(placeOf("/organizations/o1/events/e1")).toEqual({ orgId: "o1", tab: "Events", eventId: "e1" });
    expect(placeOf("/organizations/o1/approvals")).toEqual({ orgId: "o1", tab: "Approvals" });
    expect(placeOf("/organizations/o1/accounting")).toBeNull();
    expect(placeOf("/account")).toBeNull();
  });
});
