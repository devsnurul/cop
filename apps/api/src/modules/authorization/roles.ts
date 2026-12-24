import { PERMISSIONS, type Conditions, type Permission } from "@cop/contracts";

type BuiltInRule = { permission: Permission; conditions: Conditions };

const all = (test: (permission: Permission) => boolean): BuiltInRule[] =>
  PERMISSIONS.filter(test).map((permission) => ({ permission, conditions: {} }));
const only = (...permissions: Permission[]) => all((p) => permissions.includes(p));
const own = (...permissions: Permission[]): BuiltInRule[] =>
  permissions.map((permission) => ({ permission, conditions: { ownOnly: true } }));

const isRead = (p: Permission) => p.endsWith(".read");
/** Reading these is as sensitive as changing other things. */
const SENSITIVE_READS: readonly Permission[] = ["identity_document.read", "audit_log.read"];
const ordinaryReads = all((p) => isRead(p) && !SENSITIVE_READS.includes(p));

export const BUILT_IN_ROLES = {
  owner: { name: "Owner", rules: all(() => true) },
  administrator: {
    name: "Administrator",
    rules: [
      ...ordinaryReads,
      ...only(
        "organization.update", "member.update", "application.update", "application.approve", "shareholder.create",
        "shareholder.update", "shareholder.approve", "role.manage", "person.manage", "event.manage", "team.manage", "committee.manage", "document.create", "approval_policy.create", "audit_log.read",
      ),
    ],
  },
  finance_manager: {
    name: "Finance manager",
    rules: [
      ...ordinaryReads,
      ...only(
        "contribution.approve", "withdrawal.approve", "expense.approve", "club_money.approve", "distribution.create", "distribution.approve",
        "journal_entry.approve", "payment.verify", "payment.reconcile", "period.close", "report.export",
      ),
    ],
  },
  accountant: {
    name: "Accountant",
    rules: [
      ...ordinaryReads,
      ...only(
        "contribution.create", "withdrawal.create", "expense.create", "club_money.create", "payment.create", "payment.verify", "payment.reconcile",
        "journal_entry.create", "document.create", "report.export",
      ),
    ],
  },
  investment_manager: {
    name: "Investment manager",
    rules: only("fund.read", "investment.read", "investment.create", "investment.update", "expense.read", "expense.create", "document.read", "document.create", "report.read"),
  },
  compliance_officer: {
    name: "Compliance officer",
    rules: only(
      "member.read", "application.read", "application.update", "application.approve", "shareholder.read", "shareholder.approve",
      "document.read", "document.create", "document.verify", "identity_document.read", "identity_document.verify", "audit_log.read",
    ),
  },
  auditor: { name: "Auditor", rules: [...all(isRead), ...only("report.export", "audit_log.export")] },
  shareholder: {
    name: "Shareholder",
    rules: own(
      "shareholder.read", "ownership.read", "fund.read", "contribution.read", "contribution.create", "withdrawal.read", "withdrawal.create",
      "payment.read", "payment.create", "distribution.read", "document.read", "document.create", "identity_document.read",
    ),
  },
  // For clubs. A treasurer records money, and someone else approves it.
  treasurer: { name: "Treasurer", rules: only("person.read", "event.read", "club_money.read", "club_money.create", "journal_entry.read", "payment.reconcile", "document.read", "document.create", "report.read", "report.export") },
  secretary: { name: "Secretary", rules: only("member.read", "application.read", "application.update", "application.approve", "person.read", "person.manage", "event.read", "event.manage", "team.read", "committee.read", "committee.manage", "document.read", "document.create") },
  coach: { name: "Coach", rules: only("person.read", "event.read", "event.manage", "team.read", "team.manage") },
  // Sees the club calendar, teams and committee, and only their own record and fees.
  club_member: { name: "Club member", rules: [...only("event.read", "team.read", "committee.read"), ...own("person.read", "club_money.read")] },
  read_only: { name: "Read-only", rules: only("report.read") },
} satisfies Record<string, { name: string; rules: BuiltInRule[] }>;

export type SystemRoleKey = keyof typeof BUILT_IN_ROLES;
