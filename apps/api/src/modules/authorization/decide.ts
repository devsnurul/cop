import type { Conditions, Permission, Rule } from "@cop/contracts";
import { SENSITIVE_READS } from "./roles";

/**
 * What the action is about. Leave a field out only when it is not known: an unknown value never
 * satisfies an allow, and never escapes a deny. Use null for "does not have one".
 */
export type Target = {
  resourceId?: string | null;
  poolId?: string | null;
  investmentId?: string | null;
  amount?: bigint | null;
  status?: string | null;
  department?: string | null;
  /** The user the record belongs to. */
  ownerId?: string | null;
  /** The user who created the request. Needed for approvals. */
  createdBy?: string | null;
  /** People whose individual record this changes. Needed for approvals. Empty when a rule affects everyone alike. */
  subjectIds?: readonly string[];
};
export type Actor = { userId: string; timezone: string; rules: readonly Rule[] };
export type Decision = { allowed: true } | { allowed: false; reason: "DENIED" | "NOT_ALLOWED" | "OWN_REQUEST" | "OWN_RECORD" };

/** undefined means the target does not say. */
type Match = boolean | undefined;

function matchScope(rule: Rule, target: Target): Match {
  if (rule.scopeType === "organization") return true;
  const id = { pool: target.poolId, investment: target.investmentId, resource: target.resourceId }[rule.scopeType];
  return id === undefined ? undefined : id === rule.scopeId;
}

function matchConditions(conditions: Conditions, actor: Actor, target: Target, now: Date): Match[] {
  const { maxAmount, statuses, departments, ownOnly, hours } = conditions;
  const results: Match[] = [];
  const known = <T>(value: T | null | undefined, test: (value: T) => boolean): Match =>
    value === undefined ? undefined : value !== null && test(value);
  if (maxAmount !== undefined) results.push(known(target.amount, (amount) => amount <= BigInt(maxAmount)));
  if (statuses) results.push(known(target.status, (status) => statuses.includes(status)));
  if (departments) results.push(known(target.department, (department) => departments.includes(department)));
  if (ownOnly) results.push(known(target.ownerId, (owner) => owner === actor.userId));
  if (hours) {
    const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: actor.timezone }).format(now));
    results.push(hour >= hours.from && hour < hours.to);
  }
  return results;
}

/** Explicit deny, then allow, then separation of duties. */
export function decide(actor: Actor, permission: Permission, target: Target = {}, now = new Date()): Decision {
  const matches = actor.rules
    .filter((rule) => rule.permission === permission && (rule.expiresAt === null || rule.expiresAt > now.getTime()))
    .map((rule) => ({ rule, checks: [matchScope(rule, target), ...matchConditions(rule.conditions, actor, target, now)] }));

  if (matches.some(({ rule, checks }) => rule.effect === "deny" && checks.every((c) => c !== false))) {
    return { allowed: false, reason: "DENIED" };
  }
  if (!matches.some(({ rule, checks }) => rule.effect === "allow" && checks.every((c) => c === true))) {
    return { allowed: false, reason: "NOT_ALLOWED" };
  }
  if (/\.(approve|verify)$/.test(permission)) {
    if (target.createdBy === undefined || target.createdBy === actor.userId) return { allowed: false, reason: "OWN_REQUEST" };
    if (!target.subjectIds || target.subjectIds.includes(actor.userId)) return { allowed: false, reason: "OWN_RECORD" };
  }
  return { allowed: true };
}

/** Whether `actor` may give `rule` to someone else. Deliberately strict: when in doubt, no. */
export function canGive(actor: Actor, rule: Rule, now = Date.now()): boolean {
  if (rule.effect === "allow" && rule.conditions.ownOnly) return true; // It only opens a person's own records.
  const held = actor.rules.filter((r) => r.permission === rule.permission && (r.expiresAt === null || r.expiresAt > now));
  if (held.some((r) => r.effect === "deny")) return false;
  return held.some((r) => {
    const { maxAmount, ...others } = r.conditions;
    const limit = rule.conditions.maxAmount;
    return (
      (r.scopeType === "organization" || (r.scopeType === rule.scopeType && r.scopeId === rule.scopeId)) &&
      (r.expiresAt === null || (rule.expiresAt !== null && rule.expiresAt <= r.expiresAt)) &&
      Object.keys(others).length === 0 &&
      (maxAmount === undefined || (limit !== undefined && BigInt(limit) <= BigInt(maxAmount)))
    );
  });
}

/** Someone with any of these must use 2FA. */
export const isPrivileged = (rules: readonly Rule[]) =>
  rules.some(
    (r) =>
      r.effect === "allow" && !r.conditions.ownOnly && (!r.permission.endsWith(".read") || SENSITIVE_READS.includes(r.permission)),
  );
