import type { ApprovalStep, Operation } from "@cop/contracts";
import { outboxInsert } from "../../platform/outbox";
import { loadRules } from "../authorization/access";
import { decide } from "../authorization/decide";
import { notify } from "../notifications/service";
import { OPERATION_DEFINITIONS } from "./operations";

export const APPROVAL_TOPIC = "approval.notify";
type Payload = { orgId: string; requestId: string; overdue: boolean };
export const notifyInsert = (db: D1Database, payload: Payload) => outboxInsert(db, APPROVAL_TOPIC, payload);

/** Queue job. Tells everyone who can decide the current step, without details of the request. */
export async function notifyApprovers(env: Pick<Env, "DB" | "APP_URL" | "EMAIL_FROM">, { orgId, requestId, overdue }: Payload, messageId: string): Promise<void> {
  const { DB: db } = env;
  const request = await db
    .prepare(
      `SELECT r.operation, r.amount, r.steps_json, r.current_step, r.subject_ids_json, r.created_by, r.payload_json, o.name, o.timezone
       FROM approval_requests r JOIN organizations o ON o.id = r.org_id WHERE r.org_id = ? AND r.id = ? AND r.status = 'pending'`,
    )
    .bind(orgId, requestId)
    .first<{
      operation: Operation; amount: number | null; steps_json: string; current_step: number; subject_ids_json: string; created_by: string; payload_json: string; name: string; timezone: string;
    }>();
  if (!request) return;
  const roleId = (JSON.parse(request.steps_json) as ApprovalStep[])[request.current_step]?.roleId ?? null;
  // shortcut: checks up to 200 staff one by one, group them by role before an organization has more.
  const { results: staff } = await db
    .prepare(
      `SELECT m.id, m.user_id FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.org_id = ?1 AND m.status = 'active' AND u.status = 'active' AND u.id <> ?2
         AND NOT EXISTS (SELECT 1 FROM approval_decisions d WHERE d.org_id = ?1 AND d.request_id = ?3 AND u.id IN (d.actor_id, d.authority_id))
         AND (EXISTS (SELECT 1 FROM membership_roles r WHERE r.org_id = ?1 AND r.membership_id = m.id AND (?4 IS NULL OR r.role_id = ?4))
              OR (?4 IS NULL AND EXISTS (SELECT 1 FROM permission_grants g WHERE g.org_id = ?1 AND g.membership_id = m.id)))
       LIMIT 200`,
    )
    .bind(orgId, request.created_by, requestId, roleId)
    .all<{ id: string; user_id: string }>();
  const about = JSON.parse(request.payload_json) as { poolId?: string | null; investmentId?: string | null };
  const target = {
    resourceId: requestId, poolId: about.poolId ?? null, investmentId: about.investmentId ?? null, department: null, ownerId: null, status: "pending",
    amount: request.amount === null ? null : BigInt(request.amount), createdBy: request.created_by,
    subjectIds: JSON.parse(request.subject_ids_json) as string[],
  };
  const people: string[] = [];
  for (const person of staff) {
    const rules = await loadRules(db, orgId, person.id);
    if (decide({ userId: person.user_id, timezone: request.timezone, rules }, OPERATION_DEFINITIONS[request.operation].permission, target).allowed) people.push(person.user_id);
  }
  const title = overdue ? "Overdue: a request needs your decision" : "A request needs your decision";
  await notify(env, { messageId, orgId, kind: "approval_needed", title, path: `/organizations/${orgId}/approvals` }, people);
}

/** Cron job. Reminds once per step. It never approves anything. */
export async function remindOverdue(db: D1Database): Promise<void> {
  const now = Date.now();
  const { results } = await db
    .prepare(
      `SELECT org_id, id FROM approval_requests WHERE status = 'pending' AND (reminded_at IS NULL OR reminded_at < step_started_at)
         AND step_started_at + json_extract(steps_json, '$[' || current_step || '].deadlineHours') * 3600000 < ? LIMIT 50`,
    )
    .bind(now)
    .all<{ org_id: string; id: string }>();
  if (results.length === 0) return;
  await db.batch(
    results.flatMap(({ org_id: orgId, id }) => [
      db.prepare("UPDATE approval_requests SET reminded_at = ? WHERE org_id = ? AND id = ? AND status = 'pending'").bind(now, orgId, id),
      notifyInsert(db, { orgId, requestId: id, overdue: true }),
    ]),
  );
}
