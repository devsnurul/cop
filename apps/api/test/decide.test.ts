import type { Conditions, Permission, Rule } from "@cop/contracts";
import { describe, expect, it } from "vitest";
import { canGive, decide, isPrivileged, type Target } from "../src/modules/authorization/decide";
import { BUILT_IN_ROLES } from "../src/modules/authorization/roles";

const rule = (permission: Permission, more: Partial<Rule> = {}): Rule => ({
  permission, effect: "allow", scopeType: "organization", scopeId: null, conditions: {}, expiresAt: null, ...more,
});
const actor = (...rules: Rule[]) => ({ userId: "me", timezone: "Asia/Dhaka", rules });
const allowed = (rules: Rule[], permission: Permission, target?: Target, now?: Date) =>
  decide(actor(...rules), permission, target, now).allowed;
const others: Target = { createdBy: "someone", subjectIds: [] };

describe("decide", () => {
  it("denies by default", () => {
    expect(allowed([], "fund.read")).toBe(false);
    expect(allowed([rule("fund.read")], "fund.update")).toBe(false);
    expect(allowed([rule("fund.read")], "fund.read")).toBe(true);
  });

  it("lets an explicit deny win over any number of allows, in any order", () => {
    const deny = rule("fund.read", { effect: "deny" });
    const poolDeny = rule("fund.read", { effect: "deny", scopeType: "pool", scopeId: "p1" });
    const allows = [rule("fund.read"), rule("fund.read", { scopeType: "pool", scopeId: "p1" })];
    expect(allowed([...allows, deny], "fund.read", { poolId: "p1" })).toBe(false);
    expect(allowed([deny, ...allows], "fund.read", { poolId: "p1" })).toBe(false);
    expect(allowed([...allows, poolDeny], "fund.read", { poolId: "p1" })).toBe(false);
    expect(allowed([...allows, poolDeny], "fund.read", { poolId: "p2" })).toBe(true);
  });

  it("treats an unknown value as a reason to refuse", () => {
    const deny = rule("fund.read", { effect: "deny", scopeType: "pool", scopeId: "p1" });
    expect(allowed([rule("fund.read"), deny], "fund.read", {})).toBe(false);
    expect(allowed([rule("fund.read"), deny], "fund.read", { poolId: null })).toBe(true);
    expect(allowed([rule("fund.read", { scopeType: "pool", scopeId: "p1" })], "fund.read", {})).toBe(false);
    expect(allowed([rule("expense.create", { conditions: { maxAmount: "100" } })], "expense.create", {})).toBe(false);
  });

  it("ignores expired rules, both allow and deny", () => {
    const now = new Date();
    const expired = { expiresAt: now.getTime() };
    expect(allowed([rule("fund.read", expired)], "fund.read", {}, now)).toBe(false);
    expect(allowed([rule("fund.read", { expiresAt: now.getTime() + 1 })], "fund.read", {}, now)).toBe(true);
    expect(allowed([rule("fund.read"), rule("fund.read", { ...expired, effect: "deny" })], "fund.read", {}, now)).toBe(true);
  });

  it.each<[Conditions, Target, Target]>([
    [{ maxAmount: "100" }, { amount: 100n }, { amount: 101n }],
    [{ maxAmount: "900719925474099300" }, { amount: 900719925474099300n }, { amount: 900719925474099301n }],
    [{ statuses: ["draft"] }, { status: "draft" }, { status: "paid" }],
    [{ departments: ["sales"] }, { department: "sales" }, { department: null }],
    [{ ownOnly: true }, { ownerId: "me" }, { ownerId: "you" }],
  ])("applies the condition %j", (conditions, yes, no) => {
    expect(allowed([rule("expense.create", { conditions })], "expense.create", yes)).toBe(true);
    expect(allowed([rule("expense.create", { conditions })], "expense.create", no)).toBe(false);
  });

  it("uses the organization's clock for hours", () => {
    const rules = [rule("fund.read", { conditions: { hours: { from: 9, to: 17 } } })];
    expect(allowed(rules, "fund.read", {}, new Date("2026-12-23T03:00:00Z"))).toBe(true); // 09:00 in Dhaka
    expect(allowed(rules, "fund.read", {}, new Date("2026-12-23T02:59:00Z"))).toBe(false);
    expect(allowed(rules, "fund.read", {}, new Date("2026-12-23T11:00:00Z"))).toBe(false); // 17:00
  });

  it("separates duties, even for an owner", () => {
    const owner = BUILT_IN_ROLES.owner.rules.map((r) => rule(r.permission));
    const reason = (target: Target) => decide(actor(...owner), "withdrawal.approve", target);
    expect(reason({ createdBy: "me", subjectIds: [] })).toEqual({ allowed: false, reason: "OWN_REQUEST" });
    expect(reason({ createdBy: "you", subjectIds: ["me"] })).toEqual({ allowed: false, reason: "OWN_RECORD" });
    expect(reason({ subjectIds: [] })).toEqual({ allowed: false, reason: "OWN_REQUEST" });
    expect(reason({ createdBy: "you" })).toEqual({ allowed: false, reason: "OWN_RECORD" });
    expect(reason(others)).toEqual({ allowed: true });
  });
});

describe("canGive", () => {
  const limited = actor(rule("expense.approve", { conditions: { maxAmount: "500" } }));
  it("needs the same permission with at least the same reach", () => {
    expect(canGive(limited, rule("expense.approve", { conditions: { maxAmount: "500" } }))).toBe(true);
    expect(canGive(limited, rule("expense.approve", { conditions: { maxAmount: "501" } }))).toBe(false);
    expect(canGive(limited, rule("expense.approve"))).toBe(false);
    expect(canGive(limited, rule("expense.read"))).toBe(false);
    const temporary = actor(rule("fund.read", { expiresAt: Date.now() + 1000 }));
    expect(canGive(temporary, rule("fund.read"))).toBe(false);
    const onePool = actor(rule("fund.read", { scopeType: "pool", scopeId: "p1" }));
    expect(canGive(onePool, rule("fund.read"))).toBe(false);
    expect(canGive(onePool, rule("fund.read", { scopeType: "pool", scopeId: "p1" }))).toBe(true);
    expect(canGive(actor(rule("fund.read"), rule("fund.read", { effect: "deny" })), rule("fund.read"))).toBe(false);
  });
});

it("requires 2FA for every built-in role except shareholder and read-only", () => {
  const free = Object.entries(BUILT_IN_ROLES)
    .filter(([, role]) => !isPrivileged(role.rules.map((r) => rule(r.permission, { conditions: r.conditions }))))
    .map(([key]) => key);
  expect(free).toEqual(["shareholder", "read_only"]);
});

it("keeps the limits of the built-in roles", () => {
  const has = (role: keyof typeof BUILT_IN_ROLES, permission: Permission) =>
    BUILT_IN_ROLES[role].rules.some((r) => r.permission === permission);
  expect(has("administrator", "withdrawal.approve")).toBe(false);
  expect(has("accountant", "distribution.approve")).toBe(false);
  expect(has("investment_manager", "journal_entry.create")).toBe(false);
  expect(has("compliance_officer", "payment.verify")).toBe(false);
  expect(BUILT_IN_ROLES.auditor.rules.every((r) => /\.(read|export)$/.test(r.permission))).toBe(true);
  expect(BUILT_IN_ROLES.shareholder.rules.every((r) => "ownOnly" in r.conditions)).toBe(true);
});
