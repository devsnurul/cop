import type { Application } from "@cop/contracts";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import type { Access } from "../authorization/access";
import { prepareRequest } from "../approvals/service";

export type ApplicationPayload = { applicationId: string; userId: string; applicant: string; message: string };
const OPEN = "status IN ('submitted', 'info_requested')";
const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");
const closed = () => new AppError(409, "ALREADY_DECIDED", "This application is already closed.");

const messageInsert = (db: D1Database, orgId: string, applicationId: string, authorId: string, body: string) =>
  db
    .prepare("INSERT INTO application_messages (org_id, id, application_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(orgId, crypto.randomUUID(), applicationId, authorId, body, Date.now());

/** Queues an email whose address is looked up now, inside the batch. */
const tellApplicant = (db: D1Database, orgId: string, applicationId: string, subject: string, text: string) => {
  const now = Date.now();
  return db
    .prepare(
      `INSERT INTO outbox (id, topic, payload_json, available_at, created_at)
       SELECT ?1, 'email.send', json_object('to', u.email, 'subject', ?2 || o.name, 'text', ?3), ?4, ?4
       FROM membership_applications a JOIN users u ON u.id = a.user_id JOIN organizations o ON o.id = a.org_id
       WHERE a.org_id = ?5 AND a.id = ?6`,
    )
    .bind(crypto.randomUUID(), subject, text, now, orgId, applicationId);
};

/** Statements for the approval engine. An approved member has no role and is not a shareholder. */
export function closeApplication(db: D1Database, orgId: string, payload: ApplicationPayload, status: "approved" | "rejected", reason = "") {
  const { applicationId, userId } = payload;
  return [
    db.prepare(`UPDATE membership_applications SET status = ? WHERE org_id = ? AND id = ? AND ${OPEN}`).bind(status, orgId, applicationId),
    ...(status === "approved"
      ? [
          db
            .prepare(
              `INSERT INTO memberships (org_id, id, user_id, status, joined_at) VALUES (?, ?, ?, 'active', ?)
               ON CONFLICT (org_id, user_id) DO UPDATE SET status = 'active', joined_at = excluded.joined_at, ended_at = NULL WHERE status = 'ended'`,
            )
            .bind(orgId, crypto.randomUUID(), userId, Date.now()),
        ]
      : []),
    tellApplicant(
      db, orgId, applicationId, "Your application to ",
      status === "approved" ? "Your application was approved. Sign in to continue." : `Your application was not approved. Reason: ${reason}`,
    ),
  ];
}

export async function apply(db: D1Database, ctx: AuditContext, user: { userId: string; name: string }, input: { slug: string; message: string }) {
  const org = await db
    .prepare(
      `SELECT o.id, (SELECT status FROM memberships WHERE org_id = o.id AND user_id = ?1) AS member,
              EXISTS (SELECT 1 FROM membership_applications WHERE org_id = o.id AND user_id = ?1 AND ${OPEN}) AS waiting
       FROM organizations o WHERE o.slug = ?2 AND o.status = 'active'`,
    )
    .bind(user.userId, input.slug)
    .first<{ id: string; member: string | null; waiting: number }>();
  if (!org) throw new AppError(404, "NOT_FOUND", "No organization has this short name.");
  if (org.member && org.member !== "ended") throw new AppError(409, "ALREADY_MEMBER", "You already belong to this organization.");
  if (org.waiting) throw new AppError(409, "ALREADY_APPLIED", "You already have an open application here.");

  const id = crypto.randomUUID();
  const payload: ApplicationPayload = { applicationId: id, userId: user.userId, applicant: user.name, message: input.message };
  const request = await prepareRequest(db, ctx, { orgId: org.id, operation: "membership_application", payload, createdBy: user.userId, subjectIds: [user.userId] });
  await db.batch([
    ...request.statements,
    db
      .prepare("INSERT INTO membership_applications (org_id, id, user_id, approval_request_id, status, created_at) VALUES (?, ?, ?, ?, 'submitted', ?)")
      .bind(org.id, id, user.userId, request.id, Date.now()),
    messageInsert(db, org.id, id, user.userId, input.message),
  ]);
  return { id };
}

type Filter = { userId: string } | { orgId: string };

export async function listApplications(db: D1Database, filter: Filter): Promise<Application[]> {
  const [where, value] = "userId" in filter ? ["a.user_id = ?", filter.userId] : [`a.org_id = ? AND a.${OPEN}`, filter.orgId];
  const { results } = await db
    .prepare(
      `SELECT a.id, a.org_id, a.user_id, a.status, a.approval_request_id, a.created_at, o.name AS org, u.name, u.email,
              (SELECT json_group_array(json_object('author', author_id, 'body', body, 'at', created_at) ORDER BY created_at)
               FROM application_messages m WHERE m.org_id = a.org_id AND m.application_id = a.id) AS messages
       FROM membership_applications a JOIN organizations o ON o.id = a.org_id JOIN users u ON u.id = a.user_id
       WHERE ${where} ORDER BY a.created_at DESC LIMIT 100`,
    )
    .bind(value)
    .all<{ id: string; user_id: string; status: Application["status"]; approval_request_id: string; created_at: number; org: string; name: string; email: string; messages: string }>();
  return results.map((a) => ({
    id: a.id,
    organizationName: a.org,
    applicantName: a.name,
    applicantEmail: a.email,
    status: a.status,
    approvalRequestId: a.approval_request_id,
    createdAt: new Date(a.created_at).toISOString(),
    messages: (JSON.parse(a.messages) as { author: string; body: string; at: number }[]).map((m) => ({
      fromApplicant: m.author === a.user_id, body: m.body, at: new Date(m.at).toISOString(),
    })),
  }));
}

/** The approval request stays open while the applicant answers. */
export async function requestInformation(db: D1Database, ctx: AuditContext, access: Access, id: string, message: string) {
  const exists = await db.prepare("SELECT 1 FROM membership_applications WHERE org_id = ? AND id = ?").bind(access.orgId, id).first();
  if (!exists) throw notFound();
  const saved = await runGuarded(db, [
    guard(db, `EXISTS (SELECT 1 FROM membership_applications WHERE org_id = ? AND id = ? AND ${OPEN})`, access.orgId, id),
    db.prepare("UPDATE membership_applications SET status = 'info_requested' WHERE org_id = ? AND id = ?").bind(access.orgId, id),
    messageInsert(db, access.orgId, id, access.userId, message),
    tellApplicant(db, access.orgId, id, "A question about your application to ", `${message}\n\nSign in to answer.`),
    auditInsert(db, ctx, { action: "application.information_requested", actorId: access.userId, orgId: access.orgId, resourceType: "application", resourceId: id }),
  ]);
  if (!saved) throw closed();
}

const findOwn = async (db: D1Database, userId: string, id: string) => {
  const row = await db
    .prepare("SELECT org_id, approval_request_id FROM membership_applications WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .first<{ org_id: string; approval_request_id: string }>();
  if (!row) throw notFound();
  return row;
};

export async function answer(db: D1Database, ctx: AuditContext, userId: string, id: string, message: string) {
  const { org_id: orgId } = await findOwn(db, userId, id);
  const saved = await runGuarded(db, [
    guard(db, "EXISTS (SELECT 1 FROM membership_applications WHERE org_id = ? AND id = ? AND status = 'info_requested')", orgId, id),
    db.prepare("UPDATE membership_applications SET status = 'submitted' WHERE org_id = ? AND id = ?").bind(orgId, id),
    messageInsert(db, orgId, id, userId, message),
    auditInsert(db, ctx, { action: "application.answered", actorId: userId, orgId, resourceType: "application", resourceId: id }),
  ]);
  if (!saved) throw new AppError(409, "NO_QUESTION", "There is no open question to answer.");
}

export async function withdraw(db: D1Database, ctx: AuditContext, userId: string, id: string) {
  const { org_id: orgId, approval_request_id: requestId } = await findOwn(db, userId, id);
  const saved = await runGuarded(db, [
    guard(db, "EXISTS (SELECT 1 FROM approval_requests WHERE org_id = ? AND id = ? AND status = 'pending')", orgId, requestId),
    db.prepare("UPDATE approval_requests SET status = 'cancelled' WHERE org_id = ? AND id = ?").bind(orgId, requestId),
    db.prepare("UPDATE membership_applications SET status = 'withdrawn' WHERE org_id = ? AND id = ?").bind(orgId, id),
    auditInsert(db, ctx, { action: "application.withdrawn", actorId: userId, orgId, resourceType: "application", resourceId: id }),
  ]);
  if (!saved) throw closed();
}
