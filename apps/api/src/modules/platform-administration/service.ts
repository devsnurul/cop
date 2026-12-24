import type { Plan, planInputSchema, platformAuditQuerySchema, platformOrganizationQuerySchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import type { Problem } from "../../platform/integrity";
import { pageStart, toPage } from "../../platform/paging";

/*
 * Platform administrators see counts, names and account details. Nothing here may read an organization's
 * money, documents or identity details.
 */

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const DEFAULT_PLAN = "free";
const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");
export const iso = (time: number) => new Date(time).toISOString();
export const isoOrNull = (time: number | null) => (time === null ? null : iso(time));

type Counts = {
  organizations: number; suspendedOrganizations: number; users: number; deactivatedUsers: number; documents: number; storageBytes: number;
  messagesWaiting: number; messagesFailed: number; oldest: number | null; pendingRecoveries: number;
};
export async function overview(db: D1Database) {
  const now = Date.now();
  const days = Array.from({ length: 30 }, (_, i) => iso(now - (29 - i) * DAY).slice(0, 10));
  const since = Date.parse(days[0] ?? "");
  const [counts, signUps, active, check] = await db.batch([
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM organizations) AS organizations, (SELECT COUNT(*) FROM organizations WHERE status = 'suspended') AS suspendedOrganizations,
                (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM users WHERE status = 'deactivated') AS deactivatedUsers,
                (SELECT COUNT(*) FROM documents) AS documents, (SELECT COALESCE(SUM(size), 0) FROM document_versions) AS storageBytes,
                (SELECT COUNT(*) FROM outbox WHERE status IN ('pending', 'sent')) AS messagesWaiting,
                (SELECT COUNT(*) FROM outbox WHERE status IN ('pending', 'sent') AND created_at < ?) AS messagesFailed,
                (SELECT MIN(created_at) FROM outbox WHERE status IN ('pending', 'sent')) AS oldest,
                (SELECT COUNT(*) FROM account_recoveries WHERE status IN ('requested', 'waiting')) AS pendingRecoveries`,
      )
      .bind(now - HOUR),
    db.prepare("SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY day").bind(since),
    db.prepare("SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(DISTINCT actor_id) AS n FROM audit_events WHERE created_at >= ? GROUP BY day").bind(since),
    db.prepare("SELECT checked_at, problems_json FROM integrity_checks ORDER BY checked_at DESC LIMIT 1"),
  ]);
  const row = counts?.results[0] as Counts | undefined;
  if (!row) throw new Error("No overview");
  const { oldest, ...rest } = row;
  const series = (result: D1Result | undefined) => {
    const found = new Map((result?.results as { day: string; n: number }[]).map((r) => [r.day, r.n]));
    return days.map((day) => ({ day, count: found.get(day) ?? 0 }));
  };
  const last = check?.results[0] as { checked_at: number; problems_json: string } | undefined;
  return {
    ...rest,
    databaseBytes: counts?.meta.size_after ?? 0,
    oldestMessageMinutes: oldest === null ? 0 : Math.floor((now - oldest) / 60_000),
    signUps: series(signUps),
    activeUsers: series(active),
    integrity: last ? { checkedAt: iso(last.checked_at), problems: JSON.parse(last.problems_json) as Problem[] } : null,
  };
}

type OrganizationRow = { id: string; name: string; slug: string; status: "active" | "suspended"; created_at: number; plan_key: string; members: number; last: number | null };
const ORGANIZATION = `o.id, o.name, o.slug, o.status, o.created_at, o.plan_key,
  (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id AND m.status = 'active') AS members, (SELECT MAX(created_at) FROM audit_events a WHERE a.org_id = o.id) AS last`;
const toOrganization = ({ created_at, plan_key, last, ...o }: OrganizationRow) => ({ ...o, planKey: plan_key, createdAt: iso(created_at), lastActivityAt: isoOrNull(last) });

export async function listOrganizations(db: D1Database, query: z.output<typeof platformOrganizationQuerySchema>) {
  // shortcut: a search reads every organization, add a search index when there are tens of thousands.
  const { results } = await db
    .prepare(
      `SELECT ${ORGANIZATION} FROM organizations o
       WHERE (o.created_at, o.id) < (?1, ?2) AND (?3 IS NULL OR o.status = ?3) AND (?4 IS NULL OR o.plan_key = ?4)
         AND (?5 = '' OR instr(lower(o.name), lower(?5)) > 0 OR instr(o.slug, lower(?5)) > 0)
       ORDER BY o.created_at DESC, o.id DESC LIMIT ?6`,
    )
    .bind(...pageStart(query.cursor), query.status ?? null, query.plan ?? null, query.search, query.limit + 1)
    .all<OrganizationRow>();
  const { items, nextCursor } = toPage(results, query.limit);
  return { items: items.map(toOrganization), nextCursor };
}

type PlanRow = { key: string; plan_name: string; max_members: number; max_funds: number; max_storage_bytes: number; active: number; price: number | null };
const PLAN = "p.key, p.name AS plan_name, p.max_members, p.max_funds, p.max_storage_bytes, p.active, p.price";
const toPlan = (p: PlanRow) => ({
  key: p.key, name: p.plan_name, active: p.active === 1, price: p.price === null ? null : String(p.price),
  limits: { members: p.max_members, funds: p.max_funds, storageBytes: p.max_storage_bytes },
});

export async function getOrganizationDetails(db: D1Database, id: string) {
  const row = await db
    .prepare(
      `SELECT ${ORGANIZATION}, ${PLAN}, o.timezone, o.require_mfa,
              (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id AND m.status = 'suspended') AS suspendedMembers,
              (SELECT COUNT(*) FROM documents d WHERE d.org_id = o.id) AS documents, (SELECT COUNT(*) FROM pools f WHERE f.org_id = o.id AND f.kind = 'fund') AS funds,
              (SELECT COALESCE(SUM(size), 0) FROM document_versions v WHERE v.org_id = o.id) AS storageBytes
       FROM organizations o JOIN plans p ON p.key = o.plan_key WHERE o.id = ?`,
    )
    .bind(id)
    .first<OrganizationRow & PlanRow & { timezone: string; require_mfa: number; suspendedMembers: number; documents: number; funds: number; storageBytes: number }>();
  if (!row) throw notFound();
  const { id: orgId, name, slug, status, created_at, plan_key, members, last } = row;
  return {
    ...toOrganization({ id: orgId, name, slug, status, created_at, plan_key, members, last }),
    timezone: row.timezone, requireMfa: row.require_mfa === 1, suspendedMembers: row.suspendedMembers, documents: row.documents,
    plan: toPlan(row), usage: { members, funds: row.funds, storageBytes: row.storageBytes },
  };
}

async function mustExist(db: D1Database, id: string) {
  if (!(await db.prepare("SELECT 1 FROM organizations WHERE id = ?").bind(id).first())) throw notFound();
}

export async function setOrganizationStatus(db: D1Database, ctx: AuditContext, actorId: string, id: string, input: { status: "active" | "suspended"; reason: string }) {
  await mustExist(db, id);
  await db.batch([
    db.prepare("UPDATE organizations SET status = ? WHERE id = ?").bind(input.status, id),
    auditInsert(db, ctx, { action: `organization.${input.status === "active" ? "activated" : "suspended"}`, actorId, orgId: id, metadata: { reason: input.reason, by: "platform" } }),
  ]);
}

export async function listPlans(db: D1Database): Promise<Plan[]> {
  const { results } = await db
    .prepare(`SELECT ${PLAN}, (SELECT COUNT(*) FROM organizations o WHERE o.plan_key = p.key) AS organizations FROM plans p ORDER BY p.created_at, p.key`)
    .all<PlanRow & { organizations: number }>();
  return results.map((p) => ({ ...toPlan(p), organizations: p.organizations }));
}

/** Creates a plan, or replaces the one with this key. Lower limits stop new additions and remove nothing. */
export async function savePlan(db: D1Database, ctx: AuditContext, actorId: string, key: string, { reason, ...input }: z.output<typeof planInputSchema>) {
  if (key === DEFAULT_PLAN && !input.active) throw new AppError(409, "DEFAULT_PLAN", "New organizations start on this plan, so it must stay active.");
  const { members, funds, storageBytes } = input.limits;
  await db.batch([
    db
      .prepare(
        `INSERT INTO plans (key, name, max_members, max_funds, max_storage_bytes, active, price, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET name = excluded.name, max_members = excluded.max_members, max_funds = excluded.max_funds,
           max_storage_bytes = excluded.max_storage_bytes, active = excluded.active, price = excluded.price`,
      )
      .bind(key, input.name, members, funds, storageBytes, Number(input.active), input.price === null ? null : Number(input.price), Date.now()),
    auditInsert(db, ctx, { action: "platform.plan_saved", actorId, resourceType: "plan", resourceId: key, metadata: { reason, ...input } }),
  ]);
}

export async function setOrganizationPlan(db: D1Database, ctx: AuditContext, actorId: string, id: string, input: { planKey: string; reason: string }) {
  await mustExist(db, id);
  const saved = await runGuarded(db, [
    guard(db, "EXISTS (SELECT 1 FROM plans WHERE key = ? AND active = 1)", input.planKey),
    db.prepare("UPDATE organizations SET plan_key = ? WHERE id = ?").bind(input.planKey, id),
    auditInsert(db, ctx, { action: "platform.organization_plan_changed", actorId, orgId: id, resourceType: "organization", resourceId: id, metadata: input }),
  ]);
  if (!saved) throw new AppError(422, "UNKNOWN_PLAN", "Choose an active plan.");
}

/** Events about accounts and by administrators. Events inside an organization can hold amounts, so they are left out. */
export const PLATFORM_EVENTS = "(org_id IS NULL OR action IN ('organization.suspended', 'organization.activated') OR (action >= 'platform.' AND action < 'platform/'))";

export async function listEvents(db: D1Database, query: z.output<typeof platformAuditQuerySchema>) {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.created_at, e.actor_id, u.name AS actor, e.org_id, o.name AS organization, e.action, e.resource_type, e.resource_id, e.result, e.metadata_json
       FROM (SELECT * FROM audit_events WHERE ${PLATFORM_EVENTS} AND (created_at, id) < (?1, ?2) AND created_at BETWEEN ?3 AND ?4
               AND substr(action, 1, length(?5)) = ?5 AND (?6 IS NULL OR actor_id = ?6) AND (?7 IS NULL OR org_id = ?7) AND (?8 IS NULL OR result = ?8)
             ORDER BY created_at DESC, id DESC LIMIT ?9) e
       LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN organizations o ON o.id = e.org_id ORDER BY e.created_at DESC, e.id DESC`,
    )
    .bind(
      ...pageStart(query.cursor), query.from ? Date.parse(query.from) : 0, query.to ? Date.parse(query.to) : Number.MAX_SAFE_INTEGER,
      query.action, query.actorId ?? null, query.organizationId ?? null, query.result ?? null, query.limit + 1,
    )
    .all<{
      id: string; created_at: number; actor_id: string | null; actor: string | null; org_id: string | null; organization: string | null;
      action: string; resource_type: string | null; resource_id: string | null; result: "ok" | "denied"; metadata_json: string;
    }>();
  const { items, nextCursor } = toPage(results, query.limit);
  return {
    items: items.map((e) => ({
      id: e.id, at: iso(e.created_at), actorId: e.actor_id, actorName: e.actor, organizationId: e.org_id, organizationName: e.organization,
      action: e.action, resourceType: e.resource_type, resourceId: e.resource_id, result: e.result, metadata: JSON.parse(e.metadata_json) as Record<string, unknown>,
    })),
    nextCursor,
  };
}
