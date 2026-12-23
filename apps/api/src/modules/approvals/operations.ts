import type { Operation, Permission, Tiers } from "@cop/contracts";
import { closeApplication, type ApplicationPayload } from "../membership/applications";

export type ApprovedRequest = { orgId: string; id: string; payload: unknown };
type Definition = {
  permission: Permission;
  /** Runs in the same batch as the final approval, so both happen or neither does. */
  onApprove: (db: D1Database, request: ApprovedRequest) => D1PreparedStatement[];
  /** Runs in the same batch as a rejection. */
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
  organization_security: {
    permission: "approval_policy.approve",
    onApprove: (db, { orgId, payload }) => [
      db.prepare("UPDATE organizations SET require_mfa = ? WHERE id = ?").bind(Number((payload as { requireMfa: boolean }).requireMfa), orgId),
    ],
  },
};

/** Used until an organization sets its own policy: one other person with the approve permission. */
export const DEFAULT_TIERS: Tiers = [{ upTo: null, steps: [{ roleId: null, requiredCount: 1, deadlineHours: null }] }];
