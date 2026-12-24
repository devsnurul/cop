import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { notifyEvent } from "../src/modules/events/notify";
import { listEvents } from "../src/modules/events/service";
import { all } from "./client";
import { addPerson, at, openClubs } from "./club";
import type { Person, Row } from "./organization";

type Member = Person & { membershipId: string };
let f: Awaited<ReturnType<typeof openClubs>>;
let coach: Member, secretary: Member, member: Member, visitor: Member;
let me: string, ali: string, team: string, theirTeam: string, theirPerson: string;
beforeAll(async () => {
  f = await openClubs();
  [coach, secretary, member, visitor] = [await f.o.join("coach"), await f.o.join("secretary"), await f.o.join("club_member"), await f.o.join("club_member")];
  [me, ali] = [await addPerson(f.o.org, "Me", { membershipId: member.membershipId }), await addPerson(f.o.org, "Ali")];
  await addPerson(f.o.org, "Gone", { status: "left" });
  await addPerson(f.o.org, "Coach", { membershipId: coach.membershipId });
  theirPerson = await addPerson(f.other.org, "Stranger");
  team = await newTeam("Tigers");
  theirTeam = String((await f.owner.client.post(`${f.other.root}/teams`, { name: "Theirs" })).data.id);
  await setPlayers(team, me);
});

async function newTeam(name: string) {
  return String((await coach.client.post(`${f.o.root}/teams`, { name })).data.id);
}
const setPlayers = (id: string, ...people: string[]) => coach.client.call("PUT", `${f.o.root}/teams/${id}/players`, { players: people.map((personId) => ({ personId })) });
const practice = (from = 24, more: object = {}) => ({ title: "Practice", kind: "practice", startsAt: at(from), endsAt: at(from + 2), ...more });
const match = (from = -3, more: object = {}) => practice(from, { title: "Final", kind: "match", teamId: team, match: { opponent: "Lions" }, ...more });
const path = (id: string, action = "") => `${f.o.root}/events/${id}${action}`;
const create = (body: object, person: Person = coach) => person.client.post(`${f.o.root}/events`, body);
const plan = async (body: object) => String((await create(body)).data.id);
const put = (id: string, action: string, body: object, person: Person = coach) => person.client.call("PUT", path(id, action), body);
const reply = (id: string, answer = "yes", person: Person = member) => person.client.post(path(id, "/reply"), { reply: answer });
const attend = (id: string, ...lines: [string, boolean | null][]) => put(id, "/attendance", { lines: lines.map(([personId, attended]) => ({ personId, attended })) });
const score = (id: string, ourScore: number, theirScore: number) => put(id, "/result", { ourScore, theirScore, note: "Good game" });
const details = async (id: string, person: Person = coach) => (await person.client.get(path(id))).data as unknown as Row & { people: Row[] };
const outbox = async (id: string) =>
  (await all("SELECT id, payload_json FROM outbox WHERE topic = 'event.changed' AND json_extract(payload_json, '$.eventId') = ? ORDER BY rowid", id)).map((m) => ({
    id: String(m.id), payload: JSON.parse(String(m.payload_json)) as Parameters<typeof notifyEvent>[1],
  }));

describe("planning", () => {
  it("lets coach and secretary plan, and everyone see", async () => {
    const id = await plan(practice(24, { location: "Field 2", teamId: team }));
    expect((await create(practice(), secretary)).status).toBe(200);
    expect((await create(practice(), member)).code).toBe("NOT_ALLOWED");
    expect(await details(id, member)).toMatchObject({ title: "Practice", location: "Field 2", teamName: "Tigers", cancelled: false, match: null, myReply: null, yes: 0, people: [] });
    for (const [action, body] of [["", practice()], ["/attendance", { lines: [{ personId: me, attended: true }] }], ["/result", { ourScore: 1, theirScore: 0 }]] as const) {
      expect((await put(id, action, body, member)).code).toBe("NOT_ALLOWED");
    }
    expect((await member.client.post(path(id, "/cancel"))).code).toBe("NOT_ALLOWED");
  });

  it("lists by start time from 30 days ago, or the range and team that is asked for", async () => {
    const mine = await newTeam("Range");
    const [later, old, soon] = [await plan(practice(50, { teamId: mine })), await plan(practice(-24 * 40, { teamId: mine })), await plan(practice(10, { teamId: mine }))];
    const ids = async (query: string) => (await f.o.list(member, `/events?teamId=${mine}${query}`)).map((e) => e.id);
    expect(await ids("")).toEqual([soon, later]);
    expect(await ids(`&from=${at(-24 * 60)}&to=${at(20)}`)).toEqual([old, soon]);
    expect(await ids(`&to=${at(-24 * 35)}`)).toEqual([old]);
    expect((await member.client.get(`${f.o.root}/events?from=yesterday`)).code).toBe("INVALID_INPUT");
  });

  it("plans a weekly event at the same local time, also when the clocks change", async () => {
    const mine = await newTeam("Weekly");
    await env.DB.prepare("UPDATE organizations SET timezone = 'Europe/London' WHERE id = ?").bind(f.o.org).run();
    try {
      const id = await plan(practice(0, { teamId: mine, startsAt: "2027-03-21T18:00:00.000Z", endsAt: "2027-03-21T19:30:00.000Z", weeks: 3 }));
      const planned = await f.o.list(member, `/events?teamId=${mine}&from=2027-01-01T00:00:00Z`);
      expect(planned.map((e) => [e.startsAt, e.endsAt])).toEqual([
        ["2027-03-21T18:00:00.000Z", "2027-03-21T19:30:00.000Z"], ["2027-03-28T17:00:00.000Z", "2027-03-28T18:30:00.000Z"], ["2027-04-04T17:00:00.000Z", "2027-04-04T18:30:00.000Z"],
      ]);
      expect(planned[0]!.id).toBe(id);
      const audits = await all("SELECT resource_id, metadata_json FROM audit_events WHERE org_id = ? AND action = 'event.created' AND metadata_json LIKE ?", f.o.org, `%${mine}%`);
      expect(audits).toHaveLength(1);
      expect(JSON.parse(String(audits[0]!.metadata_json))).toMatchObject({ events: 3 });
      await coach.client.post(path(id, "/cancel"));
      expect((await f.o.list(member, `/events?teamId=${mine}&from=2027-01-01T00:00:00Z`)).map((e) => e.cancelled)).toEqual([true, false, false]);
    } finally {
      await env.DB.prepare("UPDATE organizations SET timezone = 'Asia/Dhaka' WHERE id = ?").bind(f.o.org).run();
    }
  });

  it("refuses a year far away instead of failing", async () => {
    for (const year of ["0000", "0099", "9999"]) expect((await coach.client.post(`${f.o.root}/events`, practice(0, { startsAt: `${year}-12-30T10:00:00.000Z`, endsAt: `${year}-12-30T11:00:00.000Z` }))).status).toBe(400);
  });

  it("reads only the caller's own reply for the list, and counts in the details", async () => {
    const mine = await newTeam("Cheap");
    const id = await plan(practice(24, { teamId: mine }));
    const others = JSON.stringify(Array.from({ length: 300 }, () => crypto.randomUUID()));
    await env.DB.batch([
      env.DB.prepare("INSERT INTO people (org_id, id, member_no, name, status, joined_on, created_at) SELECT ?, value, value, 'Many', 'left', '2026-01-01', 1 FROM json_each(?)").bind(f.o.org, others),
      env.DB.prepare("INSERT INTO event_people (org_id, event_id, person_id, reply) SELECT ?, ?, value, 'yes' FROM json_each(?)").bind(f.o.org, id, others),
    ]);
    await reply(id, "maybe");
    const [listed] = await f.o.list(member, `/events?teamId=${mine}`);
    expect(listed).toMatchObject({ id, myReply: "maybe" });
    expect(listed).not.toHaveProperty("yes");
    expect(await details(id, member)).toMatchObject({ yes: 300, maybe: 1, no: 0, attended: 0, myReply: "maybe" });
    let rowsRead = 0;
    const counting = { prepare: (sql: string) => ({ bind: (...values: unknown[]) => ({ all: async () => {
      const answer = await env.DB.prepare(sql).bind(...values).all();
      rowsRead += answer.meta.rows_read;
      return answer;
    } }) }) } as unknown as D1Database;
    const access = { orgId: f.o.org, membershipId: member.membershipId, userId: "", timezone: "Asia/Dhaka", rules: [] };
    await listEvents(counting, access, { from: at(23), to: at(25), teamId: mine });
    expect(rowsRead).toBeGreaterThan(0);
    expect(rowsRead).toBeLessThan(100);
  });

  it("plans all the weeks or none, up to 52, and never repeats a match", async () => {
    const mine = await newTeam("All or none");
    const planned = async () => (await f.o.list(member, `/events?teamId=${mine}`)).length;
    await env.DB.prepare("CREATE TRIGGER stop_third BEFORE INSERT ON events WHEN (SELECT COUNT(*) FROM events WHERE team_id = NEW.team_id) = 2 BEGIN SELECT RAISE(ABORT, 'stop'); END").run();
    try {
      expect((await create(practice(24, { teamId: mine, weeks: 3 }))).status).toBe(500);
    } finally {
      await env.DB.prepare("DROP TRIGGER stop_third").run();
    }
    expect(await planned()).toBe(0);
    for (const weeks of [0, 1.5, 53]) expect((await create(practice(24, { teamId: mine, weeks }))).code).toBe("INVALID_INPUT");
    expect((await create(match(24, { teamId: mine, weeks: 2 }))).code).toBe("INVALID_INPUT");
    expect(await planned()).toBe(0);
    await plan(practice(24, { teamId: mine, weeks: 52 }));
    expect(await planned()).toBe(52);
    const told = await all("SELECT id FROM outbox WHERE topic = 'event.changed' AND payload_json ->> 'eventId' IN (SELECT id FROM events WHERE team_id = ?)", mine);
    expect(told).toEqual([]);
  });

  it("refuses teams, people and events of another club", async () => {
    const id = await plan(practice());
    expect(await create(practice(24, { teamId: theirTeam }))).toMatchObject({ status: 422, code: "TEAM_NOT_FOUND" });
    expect((await put(id, "", practice(24, { teamId: theirTeam }))).code).toBe("TEAM_NOT_FOUND");
    expect((await attend(id, [ali, true], [theirPerson, true])).code).toBe("PERSON_NOT_FOUND");
    expect(await details(id)).toMatchObject({ attended: 0 });
    const theirs = String((await f.owner.client.post(`${f.other.root}/events`, practice())).data.id);
    expect((await coach.client.get(path(theirs))).status).toBe(404);
    expect((await put(theirs, "", practice())).status).toBe(404);
    expect((await attend(theirs, [ali, true])).status).toBe(404);
    expect((await score(theirs, 1, 0)).status).toBe(404);
    expect((await reply(theirs)).status).toBe(404);
    expect((await coach.client.post(path(theirs, "/cancel"))).status).toBe(404);
    expect((await f.o.list(coach, "/events")).map((e) => e.id)).not.toContain(theirs);
  });
});

describe("replies and attendance", () => {
  it("takes a reply only for the person who is signed in", async () => {
    const id = await plan(practice());
    await reply(id, "maybe");
    expect((await reply(id, "yes")).status).toBe(200);
    expect(await details(id, member)).toMatchObject({ myReply: "yes", yes: 1, maybe: 0, no: 0, people: [] });
    expect(await details(id)).toMatchObject({ myReply: null, yes: 1 });
    expect((await reply(id, "yes", visitor)).code).toBe("NOT_IN_REGISTER");
    const person = await addPerson(f.o.org, "Paused", { membershipId: visitor.membershipId, status: "paused" });
    expect((await reply(id, "yes", visitor)).code).toBe("PERSON_NOT_ACTIVE");
    await env.DB.prepare("UPDATE people SET membership_id = NULL WHERE org_id = ? AND id = ?").bind(f.o.org, person).run();
    expect((await reply(await plan(practice(-5)))).code).toBe("EVENT_OVER");
  });

  it("keeps replies when attendance is saved, and attendance when a reply comes", async () => {
    const id = await plan(practice(-1, { teamId: team }));
    await reply(id, "no");
    expect((await attend(id, [me, true], [ali, false])).status).toBe(200);
    const row = async (personId: string) => (await details(id)).people.find((p) => p.personId === personId);
    expect(await row(me)).toMatchObject({ reply: "no", attended: true });
    expect(await row(ali)).toMatchObject({ reply: null, attended: false });
    await reply(id, "yes");
    expect(await row(me)).toMatchObject({ reply: "yes", attended: true });
    await attend(id, [me, null], [ali, null]);
    expect(await row(me)).toMatchObject({ reply: "yes", attended: null });
    expect(await row(ali)).toBeUndefined();
  });

  it("lists the squad, or every active person, and keeps past attendance of someone who left the squad", async () => {
    const mine = await newTeam("Squad");
    await setPlayers(mine, me);
    const [forTeam, forAll] = [await plan(practice(-1, { teamId: mine })), await plan(practice())];
    const names = async (id: string) => (await details(id)).people.map((p) => p.name);
    expect(await names(forTeam)).toEqual(["Me"]);
    expect(await names(forAll)).toEqual(expect.arrayContaining(["Ali", "Me"]));
    expect(await names(forAll)).not.toContain("Gone");
    await attend(forTeam, [me, true]);
    await setPlayers(mine, ali);
    expect(await names(forTeam)).toEqual(["Ali", "Me"]);
    expect(await details(forTeam)).toMatchObject({ attended: 1 });
  });
});

describe("matches", () => {
  it("counts wins, draws, losses and goals, without cancelled matches", async () => {
    const mine = await newTeam("Record");
    const played = async (us: number, them: number) => {
      const id = await plan(match(-3, { teamId: mine }));
      expect((await score(id, us, them)).status).toBe(200);
      return id;
    };
    const [won] = [await played(3, 1), await played(2, 2), await played(0, 4)];
    await plan(match(-3, { teamId: mine }));
    const record = async () => (await f.o.list(member, "/teams")).find((t) => t.id === mine);
    expect(await record()).toMatchObject({ played: 3, won: 1, drawn: 1, lost: 1, scored: 5, conceded: 7 });
    expect((await details(won)).match).toEqual({ opponent: "Lions", place: "home", competition: "", ourScore: 3, theirScore: 1, note: "Good game" });
    await coach.client.post(path(won, "/cancel"));
    expect(await record()).toMatchObject({ played: 2, won: 0, drawn: 1, lost: 1, scored: 2, conceded: 6 });
  });

  it("takes a result only for a match that has started", async () => {
    expect((await score(await plan(practice(-3)), 1, 0)).code).toBe("NOT_A_MATCH");
    expect((await score(await plan(match(3)), 1, 0)).code).toBe("MATCH_NOT_STARTED");
  });

  it("stays a started match once it has a result", async () => {
    const id = await plan(match());
    expect((await put(id, "", practice(-3))).status).toBe(200);
    expect((await put(id, "", match())).status).toBe(200);
    await score(id, 1, 0);
    expect((await put(id, "", practice(-3))).code).toBe("MATCH_HAS_RESULT");
    expect((await put(id, "", match(3))).code).toBe("MATCH_HAS_RESULT");
    expect((await put(id, "", match(-3, { match: { opponent: "Bears" } }))).status).toBe(200);
    expect((await details(id)).match).toMatchObject({ opponent: "Bears", ourScore: 1 });
  });
});

describe("cancelling and moving", () => {
  it("keeps a cancelled event and takes nothing more for it", async () => {
    const id = await plan(match(-1));
    expect((await coach.client.post(path(id, "/cancel"))).status).toBe(200);
    expect(await details(id, member)).toMatchObject({ cancelled: true });
    for (const refused of [await reply(id), await attend(id, [me, true]), await score(id, 1, 0), await put(id, "", match(-1)), await coach.client.post(path(id, "/cancel"))]) {
      expect(refused.code).toBe("EVENT_CANCELLED");
    }
    expect((await all("SELECT action FROM audit_events WHERE org_id = ? AND resource_id = ? ORDER BY rowid", f.o.org, id)).map((a) => a.action)).toEqual(["event.created", "event.cancelled"]);
  });

  it("tells linked players of a new time and of a cancelled event, once", async () => {
    const body = practice(30, { title: "Drill", teamId: team });
    const id = await plan(body);
    await put(id, "", { ...body, location: "Field 3" });
    expect(await outbox(id)).toEqual([]);
    await put(id, "", { ...body, startsAt: at(29) });
    const [moved] = await outbox(id);
    for (let i = 0; i < 2; i++) await notifyEvent(env, moved!.payload, moved!.id);
    await coach.client.post(path(id, "/cancel"));
    const messages = await outbox(id);
    expect(messages).toHaveLength(2);
    // The first message arrives again after the event was cancelled.
    for (const m of messages) await notifyEvent(env, m.payload, m.id);
    const titles = async (person: Person) => ((await person.client.get("/notifications")).data as unknown as { items: Row[] }).items.map((n) => n.title).filter((t) => String(t).endsWith("Drill")).sort();
    expect(await titles(member)).toEqual(["Cancelled: Drill", "New time: Drill"]);
    expect(await titles(coach)).toEqual([]);
  });

  it("gives one notice after several changes in a row, also when it moves back, and not before things settle", async () => {
    const body = practice(40, { title: "Sprint" });
    const id = await plan(body);
    for (const hour of [39, 38, 39]) await put(id, "", { ...body, startsAt: at(hour) });
    const messages = await outbox(id);
    expect(messages).toHaveLength(3);
    const [timing] = await all("SELECT MIN(available_at - created_at) AS wait FROM outbox WHERE topic = 'event.changed' AND payload_json ->> 'eventId' = ?", id);
    expect(timing).toEqual({ wait: 300_000 });
    for (const m of messages) await notifyEvent(env, m.payload, m.id);
    const told = await all("SELECT id, title FROM notifications WHERE org_id = ? AND title LIKE '%Sprint'", f.o.org);
    expect(told).toHaveLength(2);
    expect(told.every((n) => n.title === "New time: Sprint" && String(n.id).startsWith(messages[2]!.id))).toBe(true);
    await coach.client.post(path(id, "/cancel"));
    expect(await all("SELECT available_at - created_at AS wait FROM outbox WHERE topic = 'event.changed' AND payload_json ->> 'eventId' = ? ORDER BY rowid DESC LIMIT 1", id)).toEqual([{ wait: 0 }]);
  });

  it("tells every linked member when the event is for the whole club, and nobody when it is over", async () => {
    const [id, over] = [await plan(practice(30, { title: "Picnic" })), await plan(practice(-30))];
    await coach.client.post(path(over, "/cancel"));
    expect(await outbox(over)).toEqual([]);
    await coach.client.post(path(id, "/cancel"));
    const [message] = await outbox(id);
    await notifyEvent(env, message!.payload, message!.id);
    const told = await all("SELECT user_id FROM notifications WHERE org_id = ? AND title = 'Cancelled: Picnic'", f.o.org);
    expect(told).toHaveLength(2);
  });
});
