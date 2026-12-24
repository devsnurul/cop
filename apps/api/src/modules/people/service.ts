import { MAX_PEOPLE, type Permission, type Person, type personDetailsSchema, type personInputSchema, type personUpdateSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { today } from "../../platform/dates";
import { AppError, registerFull } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";

type Input = z.output<typeof personInputSchema>;
type PersonRow = {
  id: string; name: string; member_no: string; category: string; status: Person["status"]; joined_on: string; left_on: string | null; phone: string; email: string;
  born_on: string | null; contact: string; no_messages: number; membership_id: string | null; user_id: string | null;
};
const SELECT = "SELECT p.*, m.user_id FROM people p LEFT JOIN memberships m ON m.org_id = p.org_id AND m.id = p.membership_id";
export const targetOf = (row: { id: string; user_id: string | null }) => ({ resourceId: row.id, ownerId: row.user_id });

/** A check for many rows. It keeps only the rules that matter, because a list can have thousands of rows. */
export function checker(access: Access, permission: Permission) {
  const actor = { ...access, rules: access.rules.filter((r) => r.permission === permission) };
  return (row: { id: string; user_id: string | null }) => decide(actor, permission, targetOf(row)).allowed;
}
/** Whether a query may read everybody. Otherwise it reads only the caller's own person. Each row is still checked. */
export const seesAll = (access: Access, permission: Permission) => decide(access, permission, { resourceId: null, ownerId: null }).allowed;

function toPerson(access: Access) {
  const manages = checker(access, "person.manage");
  return (row: PersonRow): Person => ({
    id: row.id, name: row.name, memberNo: row.member_no, category: row.category, status: row.status, joinedOn: row.joined_on, leftOn: row.left_on,
    private: row.user_id === access.userId || manages(row)
      ? { phone: row.phone, email: row.email, bornOn: row.born_on, contact: row.contact, noMessages: row.no_messages === 1, membershipId: row.membership_id }
      : null,
  });
}

export async function findPerson(db: D1Database, orgId: string, id: string): Promise<PersonRow> {
  const row = await db.prepare(`${SELECT} WHERE p.org_id = ? AND p.id = ?`).bind(orgId, id).first<PersonRow>();
  if (!row) throw new AppError(404, "NOT_FOUND", "Not found.");
  return row;
}

export async function listPeople(db: D1Database, access: Access): Promise<Person[]> {
  // shortcut: no paging up to MAX_PEOPLE, add it when that limit goes up.
  const query = seesAll(access, "person.read")
    ? db.prepare(`${SELECT} WHERE p.org_id = ? ORDER BY p.name, p.id`).bind(access.orgId)
    : db.prepare(`${SELECT} WHERE p.org_id = ? AND p.membership_id = ?`).bind(access.orgId, access.membershipId);
  const { results } = await query.all<PersonRow>();
  return results.filter(checker(access, "person.read")).map(toPerson(access));
}

export async function personDetails(db: D1Database, access: Access, row: PersonRow): Promise<z.infer<typeof personDetailsSchema>> {
  const now = today(access.timezone);
  const [teams, posts, counts] = await db.batch([
    db.prepare("SELECT t.id, t.name, x.position FROM team_players x JOIN teams t ON t.org_id = x.org_id AND t.id = x.team_id WHERE x.org_id = ? AND x.person_id = ? ORDER BY t.name").bind(access.orgId, row.id),
    db.prepare("SELECT id, title, starts_on AS startsOn, ends_on AS endsOn FROM committee_posts WHERE org_id = ? AND person_id = ? ORDER BY starts_on DESC").bind(access.orgId, row.id),
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM event_people x JOIN events e ON e.org_id = x.org_id AND e.id = x.event_id WHERE x.org_id = ?1 AND x.person_id = ?2 AND x.attended = 1 AND e.cancelled_at IS NULL) AS attended,
                (SELECT COUNT(*) FROM event_people x JOIN events e ON e.org_id = x.org_id AND e.id = x.event_id WHERE x.org_id = ?1 AND x.person_id = ?2 AND x.attended = 0 AND e.cancelled_at IS NULL) AS missed,
                (SELECT CAST(COALESCE(SUM(owed), 0) AS TEXT) FROM dues WHERE org_id = ?1 AND person_id = ?2) AS outstanding`,
      )
      .bind(access.orgId, row.id),
  ]);
  const { attended, missed, outstanding } = counts?.results[0] as { attended: number; missed: number; outstanding: string };
  return {
    ...toPerson(access)(row),
    teams: teams?.results as { id: string; name: string; position: string }[],
    posts: (posts?.results as { id: string; title: string; startsOn: string; endsOn: string | null }[]).map((p) => ({
      ...p, personId: row.id, personName: row.name, current: p.startsOn <= now && (p.endsOn === null || p.endsOn >= now),
    })),
    attended, missed, outstanding: checker(access, "club_money.read")(row) ? outstanding : null,
  };
}

/** A person without a number gets the next free one, worked out by the insert itself, so two at once never get the same. */
const insertPeople = (db: D1Database, orgId: string, people: (Omit<Input, "membershipId" | "noMessages"> & Partial<Input> & { id: string })[]) =>
  db
    .prepare(
      `INSERT INTO people (org_id, id, member_no, name, category, joined_on, phone, email, born_on, contact, no_messages, membership_id, created_at)
       WITH input AS (SELECT key, value, value ->> 'memberNo' AS no FROM json_each(?2)),
         highest AS (SELECT COALESCE(MAX(CAST(no AS INTEGER)), 0) AS n FROM (SELECT member_no AS no FROM people WHERE org_id = ?1 UNION ALL SELECT no FROM input)
           WHERE no <> '' AND no NOT GLOB '*[^0-9]*' AND length(no) <= 8)
       SELECT ?1, value ->> 'id', CASE WHEN no <> '' THEN no ELSE (SELECT n FROM highest) + ROW_NUMBER() OVER (PARTITION BY no = '' ORDER BY key) END,
              value ->> 'name', value ->> 'category', value ->> 'joinedOn', value ->> 'phone', value ->> 'email', value ->> 'bornOn', value ->> 'contact', COALESCE(value ->> 'noMessages', 0), value ->> 'membershipId', ?3
       FROM input`,
    )
    .bind(orgId, JSON.stringify(people), Date.now());

/** Goes after the insert in the same batch, and counts once however many people were added. */
const fits = (db: D1Database, orgId: string) => guard(db, "(SELECT COUNT(*) FROM people WHERE org_id = ?) <= ?", orgId, MAX_PEOPLE);
/** Whoever could unlink their own account could then approve their own fees. */
const notOwn = (access: Access, ...membershipIds: (string | null)[]) => {
  if (membershipIds.includes(access.membershipId)) throw new AppError(403, "OWN_PERSON", "This is your own record in the register. Someone else must add or change it.");
};

/** An account must be an active member here. A link that already exists may stay. */
async function mustBeMember(db: D1Database, orgId: string, membershipId: string | null, personId: string | null) {
  if (!membershipId) return;
  const found = await db
    .prepare("SELECT 1 FROM memberships m WHERE m.org_id = ?1 AND m.id = ?2 AND (m.status = 'active' OR EXISTS (SELECT 1 FROM people WHERE org_id = ?1 AND id = ?3 AND membership_id = ?2))")
    .bind(orgId, membershipId, personId)
    .first();
  if (!found) throw new AppError(422, "UNKNOWN_MEMBER", "Choose an active member of this organization.");
}

export async function addPerson(db: D1Database, ctx: AuditContext, access: Access, input: Input) {
  notOwn(access, input.membershipId);
  await mustBeMember(db, access.orgId, input.membershipId, null);
  const id = crypto.randomUUID();
  const saved = await runGuarded(db, [
    insertPeople(db, access.orgId, [{ ...input, id }]),
    fits(db, access.orgId),
    auditInsert(db, ctx, { action: "person.added", actorId: access.userId, orgId: access.orgId, resourceType: "person", resourceId: id }),
  ]);
  if (!saved) throw registerFull();
  return { id };
}

export async function importPeople(db: D1Database, ctx: AuditContext, access: Access, people: Omit<Input, "membershipId" | "noMessages">[]) {
  const numbers = people.map((p) => p.memberNo.toLowerCase());
  const { results } = await db
    .prepare("SELECT key FROM json_each(?) WHERE value <> '' AND EXISTS (SELECT 1 FROM people WHERE org_id = ? AND lower(member_no) = lower(value))")
    .bind(JSON.stringify(numbers), access.orgId)
    .all<{ key: number }>();
  const used = new Set(results.map((r) => r.key));
  const seen = new Set<string>();
  const fields: Record<string, string[]> = {};
  numbers.forEach((no, i) => {
    if (used.has(i)) fields[`people.${i}.memberNo`] = ["Another person has this member number."];
    else if (no && seen.has(no)) fields[`people.${i}.memberNo`] = ["This member number is in the list twice."];
    seen.add(no);
  });
  if (Object.keys(fields).length > 0) throw new AppError(422, "INVALID_INPUT", "Some member numbers can't be used. Nobody was added.", fields);
  const saved = await runGuarded(db, [
    insertPeople(db, access.orgId, people.map((p) => ({ ...p, id: crypto.randomUUID() }))),
    fits(db, access.orgId),
    auditInsert(db, ctx, { action: "people.imported", actorId: access.userId, orgId: access.orgId, metadata: { count: people.length } }),
  ]);
  if (!saved) throw registerFull();
  return { created: people.length };
}

export async function updatePerson(db: D1Database, ctx: AuditContext, access: Access, before: PersonRow, input: z.output<typeof personUpdateSchema>) {
  const { orgId } = access;
  notOwn(access, before.membership_id, input.membershipId);
  await mustBeMember(db, orgId, input.membershipId, before.id);
  const old = {
    name: before.name, memberNo: before.member_no, category: before.category, joinedOn: before.joined_on, phone: before.phone, email: before.email,
    bornOn: before.born_on, contact: before.contact, noMessages: before.no_messages === 1, membershipId: before.membership_id, status: before.status,
  };
  const changed = (Object.keys(old) as (keyof typeof old)[]).filter((key) => input[key] !== undefined && old[key] !== input[key]);
  const saved = await runGuarded(db, [
    // A waiting request remembers whose fee it is about. A new link would let that person approve their own.
    guard(
      db,
      `(SELECT membership_id FROM people WHERE org_id = ?1 AND id = ?2) IS ?3 OR NOT EXISTS (SELECT 1 FROM approval_requests WHERE org_id = ?1 AND status = 'pending'
         AND operation IN ('due_payment', 'due_waiver', 'club_money_reversal') AND payload_json ->> 'personId' = ?2)`,
      orgId, before.id, input.membershipId,
    ),
    db
      .prepare(
        `UPDATE people SET name = ?1, member_no = ?2, category = ?3, joined_on = ?4, phone = ?5, email = ?6, born_on = ?7, contact = ?8, membership_id = ?9, status = ?10,
           left_on = CASE WHEN ?10 = 'left' THEN COALESCE(left_on, ?11) END, no_messages = COALESCE(?14, no_messages)
         WHERE org_id = ?12 AND id = ?13`,
      )
      .bind(input.name, input.memberNo, input.category, input.joinedOn, input.phone, input.email, input.bornOn, input.contact, input.membershipId, input.status, today(access.timezone), orgId, before.id, input.noMessages === undefined ? null : Number(input.noMessages)),
    // Names of fields only, because their values are private.
    auditInsert(db, ctx, { action: "person.updated", actorId: access.userId, orgId, resourceType: "person", resourceId: before.id, metadata: { changed, status: input.status } }),
  ]);
  if (!saved) throw new AppError(409, "REQUESTS_WAITING", "A fee request about this person is waiting for approval. Decide it before you change their account.");
}
