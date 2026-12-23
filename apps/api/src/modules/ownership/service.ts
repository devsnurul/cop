import type { ShareClass, shareChangeSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import type { ApprovedRequest } from "../approvals/operations";
import { prepareRequest } from "../approvals/service";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";
import { findShareholder } from "../shareholders/service";

type Change = z.output<typeof shareChangeSchema>;

/** Today where the organization is, as YYYY-MM-DD. */
export const today = (timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());

export async function listClasses(db: D1Database, orgId: string): Promise<ShareClass[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.name, CAST(c.authorized_shares AS TEXT) AS authorizedShares,
              (SELECT CAST(COALESCE(SUM(delta_shares), 0) AS TEXT) FROM share_transactions t WHERE t.org_id = c.org_id AND t.share_class_id = c.id) AS issuedShares
       FROM share_classes c WHERE c.org_id = ? ORDER BY c.name`,
    )
    .bind(orgId)
    .all<ShareClass>();
  return results;
}
async function findClass(db: D1Database, orgId: string, id: string) {
  const found = (await listClasses(db, orgId)).find((c) => c.id === id);
  if (!found) throw new AppError(404, "NOT_FOUND", "Not found.");
  return found;
}

export async function addClass(db: D1Database, ctx: AuditContext, access: Access, input: { name: string; authorizedShares: string }) {
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare("INSERT INTO share_classes (org_id, id, name, authorized_shares, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(access.orgId, id, input.name, Number(input.authorizedShares), Date.now()),
    auditInsert(db, ctx, { action: "share_class.created", actorId: access.userId, orgId: access.orgId, resourceType: "share_class", resourceId: id, metadata: input }),
  ]);
  return { id };
}

/** Nothing changes until someone who is not part of it approves. */
export async function askChange(db: D1Database, ctx: AuditContext, access: Access, input: Change) {
  if (input.effectiveDate > today(access.timezone)) throw new AppError(422, "FUTURE_DATE", "The date can't be in the future.");
  const [shareClass, from, to] = await Promise.all([
    findClass(db, access.orgId, input.shareClassId),
    findShareholder(db, access.orgId, input.shareholderId),
    input.toShareholderId ? findShareholder(db, access.orgId, input.toShareholderId) : null,
  ]);
  const gaining = to ?? (input.kind === "issue" ? from : null);
  if (gaining && gaining.status !== "active") throw new AppError(409, "NOT_ACTIVE", "This shareholder is not approved yet.");
  return prepareRequest(db, ctx, {
    orgId: access.orgId, operation: "share_change", createdBy: access.userId,
    payload: { ...input, shareClass: shareClass.name, shareholder: from.legal_name, toShareholder: to?.legal_name ?? null },
    subjectIds: [from.user_id, to?.user_id].filter((id) => id != null),
  });
}

/** Triggers refuse a holding below zero, too many shares, and dates that are already settled. */
export function applyShareChange(db: D1Database, { orgId, id, payload }: ApprovedRequest) {
  const { kind, shareClassId, shareholderId, toShareholderId, shares, effectiveDate } = payload as Change;
  const move = (holder: string, delta: number) =>
    db
      .prepare(
        `INSERT INTO share_transactions (org_id, id, share_class_id, shareholder_id, delta_shares, kind, effective_date, approval_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(orgId, crypto.randomUUID(), shareClassId, holder, delta, kind, effectiveDate, id, Date.now());
  const count = Number(shares);
  if (kind === "issue") return [move(shareholderId, count)];
  return [move(shareholderId, -count), ...(toShareholderId ? [move(toShareholderId, count)] : [])];
}

type Row = { id: string; shareholderId: string; legalName: string; user_id: string | null };
const mayRead = (access: Access) => (row: Row) => decide(access, "ownership.read", { resourceId: row.shareholderId, ownerId: row.user_id }).allowed;

/** Always calculated from the movements. The total is shown to everyone who may see any holding, so a share can be read as a percentage. */
export async function holdings(db: D1Database, access: Access, classId: string, date: string) {
  await findClass(db, access.orgId, classId);
  const { results } = await db
    .prepare(
      `SELECT s.id AS shareholderId, s.legal_name AS legalName, m.user_id, CAST(SUM(t.delta_shares) AS TEXT) AS shares
       FROM share_transactions t JOIN shareholders s ON s.org_id = t.org_id AND s.id = t.shareholder_id
       LEFT JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id
       WHERE t.org_id = ? AND t.share_class_id = ? AND t.effective_date <= ? GROUP BY s.id HAVING SUM(t.delta_shares) > 0 ORDER BY SUM(t.delta_shares) DESC, s.legal_name`,
    )
    .bind(access.orgId, classId, date)
    .all<Row & { shares: string }>();
  return {
    date,
    totalShares: results.reduce((sum, r) => sum + BigInt(r.shares), 0n).toString(),
    holders: results.filter(mayRead(access)).map(({ shareholderId, legalName, shares }) => ({ shareholderId, legalName, shares })),
  };
}

export async function history(db: D1Database, access: Access, classId: string) {
  await findClass(db, access.orgId, classId);
  const { results } = await db
    .prepare(
      `SELECT t.id, t.shareholder_id AS shareholderId, s.legal_name AS legalName, m.user_id, t.kind, CAST(t.delta_shares AS TEXT) AS shares, t.effective_date AS effectiveDate
       FROM share_transactions t JOIN shareholders s ON s.org_id = t.org_id AND s.id = t.shareholder_id
       LEFT JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id
       WHERE t.org_id = ? AND t.share_class_id = ? ORDER BY t.effective_date DESC, t.created_at DESC LIMIT 200`,
    )
    .bind(access.orgId, classId)
    .all<Row & { kind: "issue" | "transfer" | "cancel"; shares: string; effectiveDate: string }>();
  return results
    .filter(mayRead(access))
    .map(({ id, shareholderId, legalName, kind, shares, effectiveDate }) => ({ id, shareholderId, legalName, kind, shares, effectiveDate }));
}
