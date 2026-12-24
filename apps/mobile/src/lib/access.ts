import type { Feature, Permission, Rule } from "@cop/contracts";

/** What this person may do here. It only decides what to show. The API checks every action itself. */
export function readRules(rules: Rule[]) {
  const allows = (rule: Rule, permission: Permission) => rule.permission === permission && rule.effect === "allow";
  return {
    can: (permission: Permission) => rules.some((rule) => allows(rule, permission)),
    /** The same, but false for someone who may only see their own records. */
    canAll: (permission: Permission) => rules.some((rule) => allows(rule, permission) && rule.scopeType === "organization" && !rule.conditions.ownOnly),
  };
}
export type Access = ReturnType<typeof readRules>;

export type TabName = "Home" | "Approvals" | "Money" | "Events" | "People";

/** What someone sees of the money and the people. The tabs and the screens use the same answer. */
export function partsOf(features: readonly Feature[], { can, canAll }: Access) {
  const [people, investing] = [features.includes("people"), features.includes("investing")];
  return {
    allFees: people && canAll("club_money.read"),
    ownFees: people && !canAll("club_money.read") && can("club_money.read"),
    funds: investing && can("fund.read"),
    commitments: investing && can("contribution.read"),
    holdings: investing && can("ownership.read") && can("shareholder.read"),
    events: features.includes("events") && can("event.read"),
    register: people && canAll("person.read"),
    ownRecord: people && !canAll("person.read") && can("person.read"),
    shareholders: investing && canAll("shareholder.read"),
    members: canAll("member.read"),
  };
}
export type Parts = ReturnType<typeof partsOf>;

export function tabsFor(parts: Parts): { name: TabName; label: string }[] {
  const money = parts.allFees || parts.ownFees || parts.funds || parts.commitments || parts.holdings;
  const onlyFees = !(parts.funds || parts.commitments || parts.holdings);
  const list = parts.register || parts.shareholders || parts.members;
  return [
    { name: "Home", label: "Home" },
    { name: "Approvals", label: "Approvals" },
    ...(money ? [{ name: "Money" as const, label: onlyFees ? (parts.allFees ? "Fees" : "My fees") : "Money" }] : []),
    ...(parts.events ? [{ name: "Events" as const, label: "Events" }] : []),
    ...(list || parts.ownRecord ? [{ name: "People" as const, label: list ? "People" : "My record" }] : []),
  ];
}

/** Where a notification leads inside the app. Null when only the website has that page. */
export function placeOf(path: string): { orgId: string; tab: TabName; eventId?: string } | null {
  const [, root, orgId, section = "", item] = path.split("/");
  if (root !== "organizations" || !orgId) return null;
  const tabs: Record<string, TabName> = { "": "Home", approvals: "Approvals", events: "Events", funds: "Money", fees: "Money", people: "People", members: "People" };
  const tab = tabs[section];
  if (!tab) return null;
  return { orgId, tab, ...(section === "events" && item ? { eventId: item } : {}) };
}
