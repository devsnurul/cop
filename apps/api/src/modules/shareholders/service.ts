import type { agreementInputSchema, representativeInputSchema, Shareholder, ShareholderDetails, shareholderInputSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import { prepareRequest } from "../approvals/service";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";

export type ShareholderRow = {
  id: string; membership_id: string | null; kind: Shareholder["kind"]; legal_name: string; identity_number: string; status: Shareholder["status"];
  approval_request_id: string; created_at: number; user_id: string | null; identity_verified: number;
};
const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");

// Identity counts as verified only while the newest version of an identity document is the verified one.
const SELECT = `SELECT s.*, m.user_id, EXISTS (
    SELECT 1 FROM documents d JOIN document_reviews r ON r.org_id = d.org_id AND r.document_id = d.id AND r.version = d.current_version
    WHERE d.org_id = s.org_id AND d.shareholder_id = s.id AND d.kind = 'identity' AND r.result = 'verified') AS identity_verified
  FROM shareholders s LEFT JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id`;

const toShareholder = (row: ShareholderRow): Shareholder => ({
  id: row.id, kind: row.kind, legalName: row.legal_name, membershipId: row.membership_id, status: row.status,
  identityVerified: row.identity_verified === 1, approvalRequestId: row.approval_request_id, createdAt: new Date(row.created_at).toISOString(),
});
export const targetOf = (row: ShareholderRow) => ({ resourceId: row.id, ownerId: row.user_id, status: row.status });

export async function findShareholder(db: D1Database, orgId: string, id: string): Promise<ShareholderRow> {
  const row = await db.prepare(`${SELECT} WHERE s.org_id = ? AND s.id = ?`).bind(orgId, id).first<ShareholderRow>();
  if (!row) throw notFound();
  return row;
}

export async function listShareholders(db: D1Database, access: Access): Promise<Shareholder[]> {
  // shortcut: no paging up to 500 shareholders, add it before an organization grows past that.
  const { results } = await db.prepare(`${SELECT} WHERE s.org_id = ? ORDER BY s.legal_name LIMIT 500`).bind(access.orgId).all<ShareholderRow>();
  return results.filter((row) => decide(access, "shareholder.read", targetOf(row)).allowed).map(toShareholder);
}

export async function getDetails(db: D1Database, ctx: AuditContext, access: Access, row: ShareholderRow): Promise<ShareholderDetails> {
  const [representatives, agreements] = await db.batch([
    db
      .prepare(`SELECT id, kind, name, relation, share_bp AS shareBp FROM shareholder_representatives WHERE org_id = ? AND shareholder_id = ? AND ended_at IS NULL ORDER BY created_at`)
      .bind(access.orgId, row.id),
    db
      .prepare(
        `SELECT a.id, a.title, a.document_id AS documentId, a.document_version AS documentVersion, a.signed_on AS signedOn, a.effective_from AS effectiveFrom,
                COALESCE(r.result = 'verified', 0) AS verified
         FROM agreements a LEFT JOIN document_reviews r ON r.org_id = a.org_id AND r.document_id = a.document_id AND r.version = a.document_version
         WHERE a.org_id = ? AND a.shareholder_id = ? ORDER BY a.effective_from DESC`,
      )
      .bind(access.orgId, row.id),
  ]);
  const visible = decide(access, "identity_document.read", targetOf(row)).allowed;
  if (visible && row.user_id !== access.userId) {
    await auditInsert(db, ctx, { action: "identity_number.viewed", actorId: access.userId, orgId: access.orgId, resourceType: "shareholder", resourceId: row.id }).run();
  }
  return {
    ...toShareholder(row),
    identityNumber: visible ? row.identity_number : null,
    identityNumberHidden: !visible,
    representatives: representatives?.results as ShareholderDetails["representatives"],
    agreements: (agreements?.results as (Omit<ShareholderDetails["agreements"][number], "verified"> & { verified: number })[]).map((a) => ({
      ...a, verified: a.verified === 1,
    })),
  };
}

/** Only records who the person is. It issues no shares or units. */
export async function registerShareholder(db: D1Database, ctx: AuditContext, access: Access, input: z.output<typeof shareholderInputSchema>) {
  const { orgId } = access;
  const member = input.membershipId
    ? await db
        .prepare("SELECT user_id FROM memberships WHERE org_id = ? AND id = ? AND status = 'active'")
        .bind(orgId, input.membershipId)
        .first<{ user_id: string }>()
    : null;
  if (input.membershipId && !member) throw notFound();
  const id = crypto.randomUUID();
  // The number is left out, because approvers may not be allowed to see it.
  const payload = { shareholderId: id, legalName: input.legalName, kind: input.kind };
  const request = await prepareRequest(db, ctx, {
    orgId, operation: "shareholder_registration", payload, createdBy: access.userId, subjectIds: member ? [member.user_id] : [],
  });
  const saved = await runGuarded(db, [
    guard(db, "NOT EXISTS (SELECT 1 FROM shareholders WHERE org_id = ? AND membership_id = ? AND status <> 'rejected')", orgId, input.membershipId),
    ...request.statements,
    db
      .prepare(
        `INSERT INTO shareholders (org_id, id, membership_id, kind, legal_name, identity_number, status, approval_request_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .bind(orgId, id, input.membershipId, input.kind, input.legalName, input.identityNumber, request.id, Date.now()),
  ]);
  if (!saved) throw new AppError(409, "ALREADY_SHAREHOLDER", "This member already has a shareholder record.");
  return { id };
}

/** For the approval engine. */
export const closeRegistration = (db: D1Database, orgId: string, payload: unknown, status: "active" | "rejected") => [
  db
    .prepare("UPDATE shareholders SET status = ? WHERE org_id = ? AND id = ?")
    .bind(status, orgId, (payload as { shareholderId: string }).shareholderId),
];

export async function addRepresentative(
  db: D1Database, ctx: AuditContext, access: Access, shareholderId: string, input: z.output<typeof representativeInputSchema>,
) {
  const id = crypto.randomUUID();
  const saved = await runGuarded(db, [
    guard(
      db,
      `(SELECT COALESCE(SUM(share_bp), 0) FROM shareholder_representatives
        WHERE org_id = ? AND shareholder_id = ? AND kind = 'nominee' AND ended_at IS NULL) + ? <= 10000`,
      access.orgId, shareholderId, input.shareBp ?? 0,
    ),
    db
      .prepare("INSERT INTO shareholder_representatives (org_id, id, shareholder_id, kind, name, relation, share_bp, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(access.orgId, id, shareholderId, input.kind, input.name, input.relation, input.shareBp, Date.now()),
    auditInsert(db, ctx, {
      action: "shareholder.representative_added", actorId: access.userId, orgId: access.orgId, resourceType: "shareholder", resourceId: shareholderId,
      metadata: { representativeId: id, kind: input.kind, shareBp: input.shareBp },
    }),
  ]);
  if (!saved) throw new AppError(409, "OVER_100_PERCENT", "The nominees' shares would add up to more than 100%.");
  return { id };
}

export async function endRepresentative(db: D1Database, ctx: AuditContext, access: Access, shareholderId: string, id: string) {
  const { meta } = await db
    .prepare("UPDATE shareholder_representatives SET ended_at = ? WHERE org_id = ? AND shareholder_id = ? AND id = ? AND ended_at IS NULL")
    .bind(Date.now(), access.orgId, shareholderId, id)
    .run();
  if (meta.changes === 0) throw notFound();
  await auditInsert(db, ctx, {
    action: "shareholder.representative_ended", actorId: access.userId, orgId: access.orgId, resourceType: "shareholder", resourceId: shareholderId,
    metadata: { representativeId: id },
  }).run();
}

export async function addAgreement(
  db: D1Database, ctx: AuditContext, access: Access, shareholderId: string, input: z.output<typeof agreementInputSchema>,
) {
  const id = crypto.randomUUID();
  const [inserted] = await db.batch([
    db
      .prepare(
        `INSERT INTO agreements (org_id, id, shareholder_id, title, document_id, document_version, signed_on, effective_from, created_at)
         SELECT org_id, ?, shareholder_id, ?, id, current_version, ?, ?, ? FROM documents
         WHERE org_id = ? AND shareholder_id = ? AND id = ? AND kind = 'agreement'`,
      )
      .bind(id, input.title, input.signedOn, input.effectiveFrom, Date.now(), access.orgId, shareholderId, input.documentId),
    db
      .prepare(
        `INSERT INTO audit_events (id, org_id, actor_id, action, resource_type, resource_id, result, request_id, ip, metadata_json, created_at)
         SELECT ?, org_id, ?, 'agreement.recorded', 'agreement', id, 'ok', ?, ?, '{}', created_at FROM agreements WHERE org_id = ? AND id = ?`,
      )
      .bind(crypto.randomUUID(), access.userId, ctx.requestId, ctx.ip, access.orgId, id),
  ]);
  if (inserted?.meta.changes === 0) throw new AppError(422, "NO_AGREEMENT_FILE", "Upload the signed agreement for this shareholder first.");
  return { id };
}
