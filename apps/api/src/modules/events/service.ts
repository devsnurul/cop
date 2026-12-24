import { localIn, toUtc, type attendanceSchema, type ClubEvent, type clubEventDetailsSchema, type eventInputSchema, type eventQuerySchema, type matchResultSchema, type newEventSchema, type replySchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";
import { requirePeople } from "../teams/service";
import { eventChangedInsert } from "./notify";

type EventInput = z.output<typeof eventInputSchema>;
type Details = z.infer<typeof clubEventDetailsSchema>;
type Match = NonNullable<ClubEvent["match"]>;
type Row = Pick<ClubEvent, "id" | "title" | "kind" | "location" | "description" | "myReply"> & {
  starts_at: number; ends_at: number; cancelled_at: number | null; team_id: string | null; team_name: string | null;
  match_json: string | null; our_score: number | null; their_score: number | null; result_note: string;
};
const DEFAULT_PAST_MS = 30 * 86_400_000;
const MAX_ROWS = 200;

const toEvent = (row: Row): ClubEvent => ({
  id: row.id, title: row.title, kind: row.kind, startsAt: new Date(row.starts_at).toISOString(), endsAt: new Date(row.ends_at).toISOString(),
  location: row.location, description: row.description, cancelled: row.cancelled_at !== null, teamId: row.team_id, teamName: row.team_name,
  myReply: row.myReply,
  match: row.match_json === null
    ? null
    : { ...(JSON.parse(row.match_json) as Pick<Match, "opponent" | "place" | "competition">), ourScore: row.our_score, theirScore: row.their_score, note: row.result_note },
});

/** `where` starts its own values at ?3. Of the replies it reads only the caller's own, so a long list stays cheap. */
async function read(db: D1Database, access: Access, where: string, ...values: unknown[]): Promise<ClubEvent[]> {
  const { results } = await db
    .prepare(
      `SELECT e.*, t.name AS team_name, x.reply AS myReply
       FROM (SELECT * FROM events WHERE org_id = ?1 AND ${where} ORDER BY starts_at, id LIMIT ${MAX_ROWS}) e
       LEFT JOIN teams t ON t.org_id = e.org_id AND t.id = e.team_id
       LEFT JOIN event_people x ON x.org_id = e.org_id AND x.event_id = e.id AND x.person_id = (SELECT id FROM people WHERE org_id = ?1 AND membership_id = ?2)
       ORDER BY e.starts_at, e.id`,
    )
    .bind(access.orgId, access.membershipId, ...values)
    .all<Row>();
  return results.map(toEvent);
}

export async function listEvents(db: D1Database, access: Access, query: z.output<typeof eventQuerySchema>): Promise<ClubEvent[]> {
  const to = query.to ? Date.parse(query.to) : null;
  const from = query.from ? Date.parse(query.from) : Math.min(Date.now(), to ?? Infinity) - DEFAULT_PAST_MS;
  const events = await read(
    db, access, "starts_at >= ?3 AND (?4 IS NULL OR starts_at < ?4) AND (?5 IS NULL OR team_id = ?5)", from, to, query.teamId ?? null,
  );
  return events.filter((e) => decide(access, "event.read", { resourceId: e.id, ownerId: null }).allowed);
}

async function findEvent(db: D1Database, access: Access, id: string): Promise<ClubEvent> {
  const [event] = await read(db, access, "id = ?3", id);
  if (!event) throw new AppError(404, "NOT_FOUND", "Not found.");
  return event;
}

export async function getEvent(db: D1Database, access: Access, id: string): Promise<Details> {
  const count = (test: string, name: string) => `COUNT(CASE WHEN ${test} THEN 1 END) AS "${name}"`;
  const [found, counts] = await Promise.all([
    findEvent(db, access, id),
    db
      .prepare(`SELECT ${["yes", "no", "maybe"].map((r) => count(`reply = '${r}'`, r)).join(", ")}, ${count("attended = 1", "attended")} FROM event_people WHERE org_id = ? AND event_id = ?`)
      .bind(access.orgId, id)
      .first<Pick<Details, "yes" | "no" | "maybe" | "attended">>(),
  ]);
  const event = { ...found, ...counts! };
  if (!decide(access, "event.manage", { resourceId: id, ownerId: null }).allowed) return { ...event, people: [] };
  const { results } = await db
    .prepare(
      `SELECT p.id AS personId, p.name, p.member_no AS memberNo, x.reply, x.attended
       FROM people p LEFT JOIN event_people x ON x.org_id = p.org_id AND x.event_id = ?2 AND x.person_id = p.id
       WHERE p.org_id = ?1 AND (x.reply IS NOT NULL OR x.attended IS NOT NULL OR CASE WHEN ?3 IS NULL THEN p.status = 'active'
         ELSE EXISTS (SELECT 1 FROM team_players t WHERE t.org_id = ?1 AND t.team_id = ?3 AND t.person_id = p.id) END)
       ORDER BY p.name, p.id`,
    )
    .bind(access.orgId, id, event.teamId)
    .all<Omit<Details["people"][number], "attended"> & { attended: number | null }>();
  return { ...event, people: results.map((p) => ({ ...p, attended: p.attended === null ? null : p.attended === 1 })) };
}

async function requireTeam(db: D1Database, orgId: string, teamId: string | null) {
  if (teamId === null || (await db.prepare("SELECT 1 FROM teams WHERE org_id = ? AND id = ?").bind(orgId, teamId).first())) return;
  const message = "Choose a team of this organization.";
  throw new AppError(422, "TEAM_NOT_FOUND", message, { teamId: [message] });
}

function mustNotBeCancelled(event: ClubEvent) {
  if (event.cancelled) throw new AppError(409, "EVENT_CANCELLED", "This event was cancelled.");
}

/** Saves only while what was checked about the event is still true. */
async function save(db: D1Database, { orgId }: Access, event: ClubEvent, statements: D1PreparedStatement[]) {
  const saved = await runGuarded(db, [
    guard(
      db, "EXISTS (SELECT 1 FROM events WHERE org_id = ? AND id = ? AND cancelled_at IS NULL AND kind = ? AND starts_at = ? AND ends_at = ? AND our_score IS ?)",
      orgId, event.id, event.kind, Date.parse(event.startsAt), Date.parse(event.endsAt), event.match?.ourScore ?? null,
    ),
    ...statements,
  ]);
  if (!saved) throw new AppError(409, "EVENT_CHANGED", "Someone changed this event at the same time. Load it again.");
}

const audit = (db: D1Database, ctx: AuditContext, { orgId, userId }: Access, action: string, id: string, metadata: Record<string, unknown> = {}) =>
  auditInsert(db, ctx, { action, actorId: userId, orgId, resourceType: "event", resourceId: id, metadata });
const summary = ({ title, kind, startsAt, endsAt, location, teamId }: ClubEvent | EventInput) => ({ title, kind, startsAt, endsAt, location, teamId });

const WEEK_MS = 7 * 86_400_000;
/** The same time on the clock there, some weeks later. */
function weeksLater(at: number, weeks: number, timezone: string) {
  const local = localIn(at, timezone);
  return at + Date.parse(toUtc(localIn(Date.parse(`${local}Z`) + weeks * WEEK_MS, "UTC"), timezone)) - Date.parse(toUtc(local, timezone));
}

export async function createEvent(db: D1Database, ctx: AuditContext, access: Access, input: z.output<typeof newEventSchema>) {
  await requireTeam(db, access.orgId, input.teamId);
  const [start, end] = [Date.parse(input.startsAt), Date.parse(input.endsAt)];
  const times = Array.from({ length: input.weeks }, (_, week) => {
    const [startsAt, endsAt] = [weeksLater(start, week, access.timezone), weeksLater(end, week, access.timezone)];
    // An hour that is skipped when the clocks change could put the end before the start.
    return { id: crypto.randomUUID(), startsAt, endsAt: endsAt > startsAt ? endsAt : startsAt + end - start };
  });
  const id = times[0]!.id;
  await db.batch([
    db
      .prepare(
        `INSERT INTO events (org_id, id, title, kind, starts_at, ends_at, location, description, team_id, match_json, created_by, created_at)
         SELECT ?, value ->> 'id', ?, ?, value ->> 'startsAt', value ->> 'endsAt', ?, ?, ?, ?, ?, ? FROM json_each(?)`,
      )
      .bind(
        access.orgId, input.title, input.kind, input.location, input.description,
        input.teamId, input.match && JSON.stringify(input.match), access.userId, Date.now(), JSON.stringify(times),
      ),
    audit(db, ctx, access, "event.created", id, { ...summary(input), events: input.weeks }),
  ]);
  return { id };
}

export async function updateEvent(db: D1Database, ctx: AuditContext, access: Access, id: string, input: EventInput) {
  const event = await findEvent(db, access, id);
  mustNotBeCancelled(event);
  const [startsAt, endsAt, now] = [Date.parse(input.startsAt), Date.parse(input.endsAt), Date.now()];
  if (event.match && event.match.ourScore !== null && (input.kind !== "match" || startsAt > now)) {
    throw new AppError(409, "MATCH_HAS_RESULT", "This match has a result, so it must stay a match that has started.");
  }
  await requireTeam(db, access.orgId, input.teamId);
  const [oldStart, oldEnd] = [Date.parse(event.startsAt), Date.parse(event.endsAt)];
  const moved = (startsAt !== oldStart || endsAt !== oldEnd) && Math.max(endsAt, oldEnd) > now;
  await save(db, access, event, [
    db
      .prepare("UPDATE events SET title = ?, kind = ?, starts_at = ?, ends_at = ?, location = ?, description = ?, team_id = ?, match_json = ? WHERE org_id = ? AND id = ?")
      .bind(input.title, input.kind, startsAt, endsAt, input.location, input.description, input.teamId, input.match && JSON.stringify(input.match), access.orgId, id),
    audit(db, ctx, access, "event.updated", id, { before: summary(event), after: summary(input) }),
    ...(moved ? [eventChangedInsert(db, { orgId: access.orgId, eventId: id, cancelled: false })] : []),
  ]);
}

export async function cancelEvent(db: D1Database, ctx: AuditContext, access: Access, id: string) {
  const event = await findEvent(db, access, id);
  mustNotBeCancelled(event);
  const now = Date.now();
  await save(db, access, event, [
    db.prepare("UPDATE events SET cancelled_at = ? WHERE org_id = ? AND id = ?").bind(now, access.orgId, id),
    audit(db, ctx, access, "event.cancelled", id),
    ...(Date.parse(event.endsAt) > now ? [eventChangedInsert(db, { orgId: access.orgId, eventId: id, cancelled: true })] : []),
  ]);
}

export async function saveAttendance(db: D1Database, ctx: AuditContext, access: Access, id: string, { lines }: z.output<typeof attendanceSchema>) {
  const event = await findEvent(db, access, id);
  mustNotBeCancelled(event);
  await requirePeople(db, access.orgId, "lines", lines.map((l) => l.personId));
  await save(db, access, event, [
    db
      .prepare(
        `INSERT INTO event_people (org_id, event_id, person_id, attended) SELECT ?, ?, value ->> 'personId', value ->> 'attended' FROM json_each(?) WHERE true
         ON CONFLICT (org_id, event_id, person_id) DO UPDATE SET attended = excluded.attended`,
      )
      .bind(access.orgId, id, JSON.stringify(lines)),
    audit(db, ctx, access, "event.attendance_saved", id, { people: lines.length }),
  ]);
}

export async function saveResult(db: D1Database, ctx: AuditContext, access: Access, id: string, input: z.output<typeof matchResultSchema>) {
  const event = await findEvent(db, access, id);
  mustNotBeCancelled(event);
  if (!event.match) throw new AppError(409, "NOT_A_MATCH", "Only a match has a result.");
  if (Date.parse(event.startsAt) > Date.now()) throw new AppError(409, "MATCH_NOT_STARTED", "This match has not started yet.");
  const { ourScore, theirScore, note } = event.match;
  await save(db, access, event, [
    db
      .prepare("UPDATE events SET our_score = ?, their_score = ?, result_note = ? WHERE org_id = ? AND id = ?")
      .bind(input.ourScore, input.theirScore, input.note, access.orgId, id),
    audit(db, ctx, access, "event.result_saved", id, { before: { ourScore, theirScore, note }, after: input }),
  ]);
}

export async function replyToEvent(db: D1Database, ctx: AuditContext, access: Access, id: string, { reply }: z.output<typeof replySchema>) {
  const event = await findEvent(db, access, id);
  mustNotBeCancelled(event);
  if (Date.parse(event.endsAt) <= Date.now()) throw new AppError(409, "EVENT_OVER", "This event is over.");
  const person = await db
    .prepare("SELECT id, status FROM people WHERE org_id = ? AND membership_id = ?")
    .bind(access.orgId, access.membershipId)
    .first<{ id: string; status: string }>();
  if (!person) throw new AppError(409, "NOT_IN_REGISTER", "Your account is not linked to the member register. Ask the club to link it.");
  if (person.status !== "active") throw new AppError(409, "PERSON_NOT_ACTIVE", "You are not an active member in the register, so you can't reply.");
  await save(db, access, event, [
    db
      .prepare(
        `INSERT INTO event_people (org_id, event_id, person_id, reply) VALUES (?, ?, ?, ?)
         ON CONFLICT (org_id, event_id, person_id) DO UPDATE SET reply = excluded.reply`,
      )
      .bind(access.orgId, id, person.id, reply),
    audit(db, ctx, access, "event.replied", id, { reply }),
  ]);
}
