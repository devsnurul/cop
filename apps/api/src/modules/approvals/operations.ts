import type { Operation, Permission, Tiers } from "@cop/contracts";
import { CAPITAL_OPERATIONS } from "../capital/operations";
import { DISTRIBUTION_OPERATION } from "../distributions/service";
import { INVESTMENT_OPERATIONS } from "../investments/service";
import { closeApplication, type ApplicationPayload } from "../membership/applications";
import { postOpening } from "../accounting/opening";
import { postManualEntry, postReversal, reopenPeriod } from "../accounting/service";
import { applyShareChange } from "../ownership/service";
import { closeRegistration } from "../shareholders/service";
import { CLUB_OPERATIONS } from "../club-money/operations";

export type ApprovedRequest = { orgId: string; id: string; payload: unknown; createdBy: string; /** Today where the organization is. */ today: string };
export type Definition = {
  permission: Permission;
  /** Runs in the same batch as the final approval, so both happen or neither does. If it reads first, it must add a guard for what it read. */
  onApprove: (db: D1Database, request: ApprovedRequest) => D1PreparedStatement[] | Promise<D1PreparedStatement[]>;
  /** Runs in the same batch as a rejection, or when the creator withdraws the request. */
  onReject?: (db: D1Database, request: ApprovedRequest, reason: string) => D1PreparedStatement[];
};

export const OPERATION_DEFINITIONS: Record<Operation, Definition> = {
  approval_policy: {
    permission: "approval_policy.approve",
    onApprove: (db, { orgId, id, payload }) => {
      const { operation, tiers } = payload as { operation: Operation; tiers: Tiers };
      return [
        db
          .prepare(
            `INSERT INTO approval_policies (org_id, operation, version, tiers_json, request_id, created_at)
             SELECT ?1, ?2, COALESCE(MAX(version), 0) + 1, ?3, ?4, ?5 FROM approval_policies WHERE org_id = ?1 AND operation = ?2`,
          )
          .bind(orgId, operation, JSON.stringify(tiers), id, Date.now()),
      ];
    },
  },
  membership_application: {
    permission: "application.approve",
    onApprove: (db, { orgId, payload }) => closeApplication(db, orgId, payload as ApplicationPayload, "approved"),
    onReject: (db, { orgId, payload }, reason) => closeApplication(db, orgId, payload as ApplicationPayload, "rejected", reason),
  },
  shareholder_registration: {
    permission: "shareholder.approve",
    onApprove: (db, { orgId, payload }) => closeRegistration(db, orgId, payload, "active"),
    onReject: (db, { orgId, payload }) => closeRegistration(db, orgId, payload, "rejected"),
  },
  journal_entry: { permission: "journal_entry.approve", onApprove: postManualEntry },
  journal_reversal: { permission: "journal_entry.approve", onApprove: postReversal },
  opening_balance: { permission: "journal_entry.approve", onApprove: postOpening },
  period_reopen: { permission: "period.reopen", onApprove: reopenPeriod },
  share_change: { permission: "ownership.approve", onApprove: applyShareChange },
  ...CAPITAL_OPERATIONS,
  ...INVESTMENT_OPERATIONS,
  ...CLUB_OPERATIONS,
  distribution: DISTRIBUTION_OPERATION,
  valuation_limit: {
    permission: "approval_policy.approve",
    onApprove: (db, { orgId, payload }) => [db.prepare("UPDATE organizations SET max_valuation_days = ? WHERE id = ?").bind((payload as { days: number }).days, orgId)],
  },
  organization_security: {
    permission: "approval_policy.approve",
    onApprove: (db, { orgId, payload }) => [
      db.prepare("UPDATE organizations SET require_mfa = ? WHERE id = ?").bind(Number((payload as { requireMfa: boolean }).requireMfa), orgId),
    ],
  },
};

/** Used until an organization sets its own policy: one other person with the approve permission. */
export const DEFAULT_TIERS: Tiers = [{ upTo: null, steps: [{ roleId: null, requiredCount: 1, deadlineHours: null }] }];
