import type { playersSchema, Team, teamDetailsSchema, teamInputSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";

/** Refuses IDs that are not in this organization's member register. */
export async function requirePeople(db: D1Database, orgId: string, field: string, ids: string[]): Promise<void> {
  const unknown = await db
    .prepare("SELECT 1 FROM json_each(?2) WHERE NOT EXISTS (SELECT 1 FROM people WHERE org_id = ?1 AND id = value) LIMIT 1")
    .bind(orgId, JSON.stringify(ids))
    .first();
  if (!unknown) return;
  const message = "Choose people from the member register of this organization.";
  throw new AppError(422, "PERSON_NOT_FOUND", message, { [field]: [message] });
}

async function read(db: D1Database, orgId: string, where = "1", ...values: string[]): Promise<Team[]> {
  // shortcut: no paging up to 500 teams, add it before a club grows past that.
  const { results } = await db
    .prepare(
      `SELECT t.id, t.name, t.sport, t.season, t.active, (SELECT COUNT(*) FROM team_players p WHERE p.org_id = t.org_id AND p.team_id = t.id) AS players,
              COUNT(e.id) AS played, COALESCE(SUM(e.our_score > e.their_score), 0) AS won, COALESCE(SUM(e.our_score = e.their_score), 0) AS drawn,
              COALESCE(SUM(e.our_score < e.their_score), 0) AS lost, COALESCE(SUM(e.our_score), 0) AS scored, COALESCE(SUM(e.their_score), 0) AS conceded
       FROM teams t LEFT JOIN events e ON e.org_id = t.org_id AND e.team_id = t.id AND e.cancelled_at IS NULL AND e.our_score IS NOT NULL
       WHERE t.org_id = ? AND ${where} GROUP BY t.id ORDER BY t.active DESC, t.name, t.season LIMIT 500`,
    )
    .bind(orgId, ...values)
    .all<Omit<Team, "active"> & { active: number }>();
  return results.map((t) => ({ ...t, active: t.active === 1 }));
}

export const listTeams = async (db: D1Database, access: Access) =>
  (await read(db, access.orgId)).filter((t) => decide(access, "team.read", { resourceId: t.id, ownerId: null }).allowed);

async function findTeam(db: D1Database, orgId: string, id: string): Promise<Team> {
  const [team] = await read(db, orgId, "t.id = ?", id);
  if (!team) throw new AppError(404, "NOT_FOUND", "Not found.");
  return team;
}

export async function getTeam(db: D1Database, orgId: string, id: string): Promise<z.infer<typeof teamDetailsSchema>> {
  const team = await findTeam(db, orgId, id);
  const { results } = await db
    .prepare(
      `SELECT p.id AS personId, p.name, p.member_no AS memberNo, tp.position, tp.shirt_no AS shirtNo, tp.captain
       FROM team_players tp JOIN people p ON p.org_id = tp.org_id AND p.id = tp.person_id WHERE tp.org_id = ? AND tp.team_id = ? ORDER BY p.name, p.id`,
    )
    .bind(orgId, id)
    .all<{ personId: string; name: string; memberNo: string; position: string; shirtNo: number | null; captain: number }>();
  return { ...team, squad: results.map((p) => ({ ...p, captain: p.captain === 1 })) };
}

type TeamInput = z.output<typeof teamInputSchema>;
/** Runs the change unless another team has the same name and season. */
async function saveTeam(db: D1Database, orgId: string, id: string, input: TeamInput, statements: D1PreparedStatement[]) {
  const free = guard(db, "NOT EXISTS (SELECT 1 FROM teams WHERE org_id = ? AND name = ? AND season = ? AND id <> ?)", orgId, input.name, input.season, id);
  if (await runGuarded(db, [free, ...statements])) return;
  const message = "Another team has this name in this season.";
  throw new AppError(409, "TEAM_NAME_TAKEN", message, { name: [message] });
}

export async function createTeam(db: D1Database, ctx: AuditContext, { orgId, userId }: Access, input: TeamInput) {
  const id = crypto.randomUUID();
  await saveTeam(db, orgId, id, input, [
    db
      .prepare("INSERT INTO teams (org_id, id, name, sport, season, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(orgId, id, input.name, input.sport, input.season, Number(input.active), Date.now()),
    auditInsert(db, ctx, { action: "team.created", actorId: userId, orgId, resourceType: "team", resourceId: id, metadata: input }),
  ]);
  return { id };
}

export async function updateTeam(db: D1Database, ctx: AuditContext, { orgId, userId }: Access, id: string, input: TeamInput) {
  const { name, sport, season, active } = await findTeam(db, orgId, id);
  await saveTeam(db, orgId, id, input, [
    db
      .prepare("UPDATE teams SET name = ?, sport = ?, season = ?, active = ? WHERE org_id = ? AND id = ?")
      .bind(input.name, input.sport, input.season, Number(input.active), orgId, id),
    auditInsert(db, ctx, {
      action: "team.updated", actorId: userId, orgId, resourceType: "team", resourceId: id, metadata: { before: { name, sport, season, active }, after: input },
    }),
  ]);
}

export async function setPlayers(db: D1Database, ctx: AuditContext, { orgId, userId }: Access, id: string, { players }: z.output<typeof playersSchema>) {
  await findTeam(db, orgId, id);
  const personIds = players.map((p) => p.personId);
  await requirePeople(db, orgId, "players", personIds);
  await db.batch([
    db.prepare("DELETE FROM team_players WHERE org_id = ? AND team_id = ?").bind(orgId, id),
    db
      .prepare(
        `INSERT INTO team_players (org_id, team_id, person_id, position, shirt_no, captain)
         SELECT ?, ?, value ->> 'personId', value ->> 'position', value ->> 'shirtNo', value ->> 'captain' FROM json_each(?)`,
      )
      .bind(orgId, id, JSON.stringify(players)),
    auditInsert(db, ctx, { action: "team.players_changed", actorId: userId, orgId, resourceType: "team", resourceId: id, metadata: { personIds } }),
  ]);
}
