import type { ApprovalRequest, ApprovalStep, Delegation, Operation, Rule, Tiers } from "@cop/contracts";
import { OPERATIONS } from "@cop/contracts";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { today } from "../../platform/dates";
import { guard, runGuarded } from "../../platform/guard";
import { loadRules, type Access } from "../authorization/access";
import { decide } from "../authorization/decide";
import { decidedInsert } from "../notifications/service";
import { notifyInsert } from "./notify";
import { DEFAULT_TIERS, OPERATION_DEFINITIONS } from "./operations";

const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");
const MAX_TRIES = 5;

export async function currentTiers(db: D1Database, orgId: string, operation: Operation) {
  const row = await db
    .prepare("SELECT version, tiers_json FROM approval_policies WHERE org_id = ? AND operation = ? ORDER BY version DESC LIMIT 1")
    .bind(orgId, operation)
    .first<{ version: number; tiers_json: string }>();
  return { operation, version: row?.version ?? 0, tiers: row ? (JSON.parse(row.tiers_json) as Tiers) : DEFAULT_TIERS };
}

export const listPolicies = (db: D1Database, orgId: string) =>
  Promise.all(OPERATIONS.map((operation) => currentTiers(db, orgId, operation)));

export async function mustHaveRoles(db: D1Database, orgId: string, tiers: Tiers) {
  const ids = [...new Set(tiers.flatMap((t) => t.steps.flatMap((s) => (s.roleId ? [s.roleId] : []))))];
  const found = await db
    .prepare("SELECT COUNT(*) AS n FROM roles WHERE org_id = ? AND id IN (SELECT value FROM json_each(?))")
    .bind(orgId, JSON.stringify(ids))
    .first<{ n: number }>();
  if (found?.n !== ids.length) throw new AppError(422, "UNKNOWN_ROLE", "One of these roles does not exist.");
}

/** Returns statements for the caller's batch, so the request and the record it is about are saved together. */
export async function prepareRequest(
  db: D1Database,
  ctx: AuditContext,
  input: { orgId: string; operation: Operation; payload: unknown; createdBy: string; subjectIds?: string[]; amount?: bigint },
) {
  const { orgId, operation, payload, createdBy, subjectIds = [], amount } = input;
  const { tiers, version } = await currentTiers(db, orgId, operation);
  // An operation without an amount gets the strictest tier.
  const tier = (amount === undefined ? undefined : tiers.find((t) => t.upTo === null || amount <= BigInt(t.upTo))) ?? tiers.at(-1);
  if (!tier) throw new Error(`No approval tier for ${operation}`);
  const id = crypto.randomUUID();
  const now = Date.now();
  return {
    id,
    statements: [
      db
        .prepare(
          `INSERT INTO approval_requests
             (org_id, id, operation, payload_json, steps_json, subject_ids_json, amount, step_started_at, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          orgId, id, operation, JSON.stringify(payload), JSON.stringify(tier.steps), JSON.stringify(subjectIds),
          amount === undefined ? null : Number(amount), now, createdBy, now,
        ),
      auditInsert(db, ctx, {
        action: "approval.requested", actorId: createdBy, orgId, resourceType: "approval_request", resourceId: id,
        metadata: { operation, policyVersion: version },
      }),
      notifyInsert(db, { orgId, requestId: id, overdue: false }),
    ],
  };
}

type RequestRow = {
  id: string; operation: Operation; payload_json: string; steps_json: string; subject_ids_json: string; amount: number | null;
  status: ApprovalRequest["status"]; current_step: number; step_started_at: number; created_by: string; created_at: number;
};

const findRequest = (db: D1Database, orgId: string, id: string) =>
  db.prepare("SELECT * FROM approval_requests WHERE org_id = ? AND id = ?").bind(orgId, id).first<RequestRow>();

/** The person whose authority is used: the actor, or someone who delegated to them for this operation, now. */
async function findAuthority(db: D1Database, access: Access, operation: Operation, onBehalfOf: string | null): Promise<Access> {
  if (!onBehalfOf) return access;
  const now = Date.now();
  const row = await db
    .prepare(
      `SELECT m.user_id FROM approval_delegations d JOIN memberships m ON m.org_id = d.org_id AND m.id = d.from_membership_id
       WHERE d.org_id = ? AND d.from_membership_id = ? AND d.to_membership_id = ? AND (d.operation IS NULL OR d.operation = ?)
         AND d.starts_at <= ? AND d.ends_at > ? AND m.status = 'active'`,
    )
    .bind(access.orgId, onBehalfOf, access.membershipId, operation, now, now)
    .first<{ user_id: string }>();
  if (!row) throw new AppError(403, "NOT_DELEGATED", "This person has not delegated this to you.");
  return { ...access, membershipId: onBehalfOf, userId: row.user_id, rules: await loadRules(db, access.orgId, onBehalfOf) };
}

const REFUSALS = {
  DENIED: ["NOT_ALLOWED", "You are not allowed to decide this."],
  NOT_ALLOWED: ["NOT_ALLOWED", "You are not allowed to decide this."],
  OWN_REQUEST: ["SELF_APPROVAL_NOT_ALLOWED", "You created this request, so someone else must decide it."],
  OWN_RECORD: ["OWN_RECORD", "This is about your own record, so someone else must decide it."],
} as const;

export async function decideRequest(
  db: D1Database,
  ctx: AuditContext,
  access: Access,
  id: string,
  input: { decision: "approve" | "reject"; reason: string; onBehalfOf: string | null },
): Promise<ApprovalRequest["status"]> {
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    const request = await findRequest(db, access.orgId, id);
    if (!request) throw notFound();
    const { permission, onApprove, onReject } = OPERATION_DEFINITIONS[request.operation];
    const authority = await findAuthority(db, access, request.operation, input.onBehalfOf);
    const about = JSON.parse(request.payload_json) as { poolId?: string | null; investmentId?: string | null };
    const target = {
      resourceId: id,
      poolId: about.poolId ?? null,
      investmentId: about.investmentId ?? null,
      amount: request.amount === null ? null : BigInt(request.amount),
      status: request.status,
      department: null,
      ownerId: null,
      createdBy: request.created_by,
      subjectIds: JSON.parse(request.subject_ids_json) as string[],
    };
    const decision = decide(authority, permission, target);
    // The delegate is checked too, so a creator cannot decide by borrowing someone's authority.
    const reason = !decision.allowed
      ? decision.reason
      : access.userId === target.createdBy
        ? "OWN_REQUEST"
        : target.subjectIds.includes(access.userId)
          ? "OWN_RECORD"
          : null;
    if (reason) {
      await auditInsert(db, ctx, {
        action: permission, actorId: access.userId, orgId: access.orgId, resourceType: "approval_request", resourceId: id, result: "denied", metadata: { reason },
      }).run();
      const [code, message] = REFUSALS[reason];
      throw new AppError(403, code, message);
    }
    if (request.status !== "pending") throw new AppError(409, "ALREADY_DECIDED", "This request is already closed.");

    const steps = JSON.parse(request.steps_json) as ApprovalStep[];
    const step = steps[request.current_step];
    if (!step) throw new Error(`Approval request ${id} has no step ${request.current_step}`);
    if (step.roleId) {
      const holds = await db
        .prepare(
          `SELECT 1 FROM membership_roles WHERE org_id = ? AND membership_id = ? AND role_id = ? AND scope_type = 'organization'
           AND (expires_at IS NULL OR expires_at > ?)`,
        )
        .bind(access.orgId, authority.membershipId, step.roleId, Date.now())
        .first();
      if (!holds) throw new AppError(403, "WRONG_ROLE", "Another role decides this step.");
    }
    const { results: earlier } = await db
      .prepare("SELECT step_no, actor_id, authority_id FROM approval_decisions WHERE org_id = ? AND request_id = ?")
      .bind(access.orgId, id)
      .all<{ step_no: number; actor_id: string; authority_id: string }>();
    const people = [access.userId, authority.userId];
    if (earlier.some((d) => people.includes(d.actor_id) || people.includes(d.authority_id))) {
      throw new AppError(409, "ALREADY_COUNTED", "This person has already decided on this request.");
    }

    const count = earlier.filter((d) => d.step_no === request.current_step).length;
    const stepDone = input.decision === "approve" && count + 1 >= step.requiredCount;
    const status =
      input.decision === "reject" ? "rejected" : stepDone && request.current_step === steps.length - 1 ? "approved" : "pending";
    const now = Date.now();
    const move = (sql: string, ...values: unknown[]) =>
      db.prepare(`UPDATE approval_requests SET ${sql} WHERE org_id = ? AND id = ?`).bind(...values, access.orgId, id);

    const saved = await runGuarded(db, [
      // Someone else may have decided since the read. Then read again, so two approvals never miss each other.
      guard(
        db,
        `EXISTS (SELECT 1 FROM approval_requests WHERE org_id = ?1 AND id = ?2 AND status = 'pending' AND current_step = ?3)
         AND (SELECT COUNT(*) FROM approval_decisions WHERE org_id = ?1 AND request_id = ?2) = ?4`,
        access.orgId, id, request.current_step, earlier.length,
      ),
      db
        .prepare(
          `INSERT INTO approval_decisions (org_id, id, request_id, step_no, actor_id, authority_id, decision, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(access.orgId, crypto.randomUUID(), id, request.current_step, access.userId, authority.userId, input.decision, input.reason, now),
      ...(status !== "pending"
        ? [move("status = ?", status)]
        : stepDone
          ? [
              move("current_step = current_step + 1, step_started_at = ?", now),
              notifyInsert(db, { orgId: access.orgId, requestId: id, overdue: false }),
            ]
          : []),
      ...(status === "approved" ? await onApprove(db, { orgId: access.orgId, id, payload: JSON.parse(request.payload_json), createdBy: request.created_by, today: today(access.timezone) }) : []),
      ...(status === "rejected" ? (onReject?.(db, { orgId: access.orgId, id, payload: JSON.parse(request.payload_json), createdBy: request.created_by, today: today(access.timezone) }, input.reason) ?? []) : []),
      ...(status === "pending" ? [] : [decidedInsert(db, { orgId: access.orgId, requestId: id })]),
      auditInsert(db, ctx, {
        action: `approval.${input.decision === "approve" ? "approved" : "rejected"}`,
        actorId: access.userId, orgId: access.orgId, resourceType: "approval_request", resourceId: id,
        metadata: { operation: request.operation, step: request.current_step, authorityId: authority.userId, status },
      }),
    ]);
    if (saved) return status;
  }
  throw new AppError(409, "CHANGED", "This request changed. Refresh and try again.");
}

export async function cancelRequest(db: D1Database, ctx: AuditContext, access: Access, id: string) {
  const request = await findRequest(db, access.orgId, id);
  if (request?.created_by !== access.userId) throw notFound();
  const saved = await runGuarded(db, [
    guard(db, "EXISTS (SELECT 1 FROM approval_requests WHERE org_id = ? AND id = ? AND status = 'pending')", access.orgId, id),
    db.prepare("UPDATE approval_requests SET status = 'cancelled' WHERE org_id = ? AND id = ?").bind(access.orgId, id),
    ...(OPERATION_DEFINITIONS[request.operation].onReject?.(db, { orgId: access.orgId, id, payload: JSON.parse(request.payload_json), createdBy: request.created_by, today: today(access.timezone) }, "Withdrawn") ?? []),
    auditInsert(db, ctx, { action: "approval.cancelled", actorId: access.userId, orgId: access.orgId, resourceType: "approval_request", resourceId: id }),
  ]);
  if (!saved) throw new AppError(409, "ALREADY_DECIDED", "This request is already closed.");
}

/** Only requests the person created, or may decide with their own permission or one delegated to them now. Waiting ones come oldest first, so a long list never hides them. */
export async function listRequests(db: D1Database, access: Access, status: ApprovalRequest["status"]): Promise<ApprovalRequest[]> {
  const canDecide = (rules: readonly Rule[]) =>
    OPERATIONS.filter((o) => rules.some((r) => r.effect === "allow" && r.permission === OPERATION_DEFINITIONS[o].permission));
  const now = new Date().toISOString();
  const received = (await listDelegations(db, access)).filter((d) => d.fromMembershipId !== access.membershipId && d.startsAt <= now);
  const delegated = await Promise.all(
    received.map(async (d) => canDecide(await loadRules(db, access.orgId, d.fromMembershipId)).filter((o) => d.operation === null || d.operation === o)),
  );
  const operations = [...canDecide(access.rules), ...delegated.flat()];
  const { results } = await db
    .prepare(
      `SELECT r.*, u.name AS creator FROM approval_requests r JOIN users u ON u.id = r.created_by
       WHERE r.org_id = ? AND r.status = ? AND (r.created_by = ? OR r.operation IN (SELECT value FROM json_each(?)))
       ORDER BY r.created_at ${status === "pending" ? "ASC" : "DESC"} LIMIT 100`,
    )
    .bind(access.orgId, status, access.userId, JSON.stringify(operations))
    .all<RequestRow & { creator: string }>();
  const { results: decisions } = await db
    .prepare(
      `SELECT d.request_id, d.step_no, a.name AS actor, b.name AS authority, d.decision, d.reason, d.created_at
       FROM approval_decisions d JOIN users a ON a.id = d.actor_id JOIN users b ON b.id = d.authority_id
       WHERE d.org_id = ? AND d.request_id IN (SELECT value FROM json_each(?)) ORDER BY d.created_at`,
    )
    .bind(access.orgId, JSON.stringify(results.map((r) => r.id)))
    .all<{ request_id: string; step_no: number; actor: string; authority: string; decision: "approve" | "reject"; reason: string; created_at: number }>();
  return results.map((r) => {
    const steps = JSON.parse(r.steps_json) as ApprovalStep[];
    const hours = steps[r.current_step]?.deadlineHours;
    return {
      id: r.id,
      operation: r.operation,
      status: r.status,
      amount: r.amount === null ? null : String(r.amount),
      payload: JSON.parse(r.payload_json) as Record<string, unknown>,
      createdBy: r.created_by,
      createdByName: r.creator,
      createdAt: new Date(r.created_at).toISOString(),
      currentStep: r.current_step,
      steps,
      overdue: r.status === "pending" && hours != null && Date.now() > r.step_started_at + hours * 3_600_000,
      decisions: decisions
        .filter((d) => d.request_id === r.id)
        .map((d) => ({ step: d.step_no, actorName: d.actor, authorityName: d.authority, decision: d.decision, reason: d.reason, at: new Date(d.created_at).toISOString() })),
    };
  });
}

/** Given by or to this person, and not over yet. */
export async function listDelegations(db: D1Database, access: Access): Promise<Delegation[]> {
  const { results } = await db
    .prepare(
      `SELECT d.*, f.name AS from_name, t.name AS to_name FROM approval_delegations d
       JOIN memberships fm ON fm.org_id = d.org_id AND fm.id = d.from_membership_id AND fm.status = 'active' JOIN users f ON f.id = fm.user_id
       JOIN memberships tm ON tm.org_id = d.org_id AND tm.id = d.to_membership_id JOIN users t ON t.id = tm.user_id
       WHERE d.org_id = ?1 AND (d.from_membership_id = ?2 OR d.to_membership_id = ?2) AND d.ends_at > ?3 ORDER BY d.starts_at`,
    )
    .bind(access.orgId, access.membershipId, Date.now())
    .all<{ id: string; from_membership_id: string; from_name: string; to_name: string; operation: Operation | null; starts_at: number; ends_at: number }>();
  return results.map((d) => ({
    id: d.id, fromMembershipId: d.from_membership_id, fromName: d.from_name, toName: d.to_name, operation: d.operation,
    startsAt: new Date(d.starts_at).toISOString(), endsAt: new Date(d.ends_at).toISOString(),
  }));
}

/** People delegate their own authority only. It is checked again at each decision, so it never outlives their role. */
export async function addDelegation(
  db: D1Database,
  ctx: AuditContext,
  access: Access,
  input: { toMembershipId: string; operation: Operation | null; startsAt: string; endsAt: string },
) {
  if (input.toMembershipId === access.membershipId) throw new AppError(422, "SAME_PERSON", "Choose someone else.");
  const member = await db
    .prepare("SELECT 1 FROM memberships WHERE org_id = ? AND id = ? AND status = 'active'")
    .bind(access.orgId, input.toMembershipId)
    .first();
  if (!member) throw notFound();
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare("INSERT INTO approval_delegations (org_id, id, from_membership_id, to_membership_id, operation, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(access.orgId, id, access.membershipId, input.toMembershipId, input.operation, Date.parse(input.startsAt), Date.parse(input.endsAt)),
    auditInsert(db, ctx, { action: "approval.delegated", actorId: access.userId, orgId: access.orgId, resourceType: "delegation", resourceId: id, metadata: input }),
  ]);
  return { id };
}

export async function removeDelegation(db: D1Database, ctx: AuditContext, access: Access, id: string) {
  const removed = await db
    .prepare("DELETE FROM approval_delegations WHERE org_id = ? AND id = ? AND from_membership_id = ?")
    .bind(access.orgId, id, access.membershipId)
    .run();
  if (removed.meta.changes === 0) throw notFound();
  await auditInsert(db, ctx, { action: "approval.delegation_removed", actorId: access.userId, orgId: access.orgId, resourceType: "delegation", resourceId: id }).run();
}
