import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { all } from "./client";
import { addPerson, openClubs } from "./club";
import type { Person } from "./organization";

let f: Awaited<ReturnType<typeof openClubs>>;
let coach: Person, secretary: Person, member: Person;
let theirPerson: string;
beforeAll(async () => {
  f = await openClubs();
  [coach, secretary, member] = [await f.o.join("coach"), await f.o.join("secretary"), await f.o.join("club_member")];
  theirPerson = await addPerson(f.other.org, "Stranger");
});
const team = async (person: Person, name: string, more: object = {}, root = f.o.root) => person.client.post(`${root}/teams`, { name, ...more });

describe("teams", () => {
  it("lets a coach make teams, and others only read them", async () => {
    const { data } = await team(coach, "Tigers", { sport: "Cricket", season: "2026" });
    const path = `${f.o.root}/teams/${String(data.id)}`;
    expect((await team(member, "Mine")).code).toBe("NOT_ALLOWED");
    expect((await team(secretary, "Mine")).code).toBe("NOT_ALLOWED");
    expect((await member.client.get(path)).data).toMatchObject({ name: "Tigers", sport: "Cricket", season: "2026", active: true, players: 0, played: 0, won: 0, scored: 0, squad: [] });
    expect((await member.client.call("PUT", path, { name: "Mine" })).code).toBe("NOT_ALLOWED");
    expect((await coach.client.call("PUT", path, { name: "Tigers", season: "2027", active: false })).status).toBe(200);
    expect(await f.o.list(secretary, "/teams")).toEqual([expect.objectContaining({ id: data.id, season: "2027", sport: "", active: false })]);
    expect((await all("SELECT action FROM audit_events WHERE org_id = ? AND resource_id = ? AND result = 'ok' ORDER BY rowid", f.o.org, data.id)).map((a) => a.action)).toEqual(["team.created", "team.updated"]);
  });

  it("refuses the same name in the same season, but only in one club", async () => {
    const [lions, bears] = [await team(coach, "Lions"), await team(coach, "Bears")];
    expect((await team(coach, "Lions")).code).toBe("TEAM_NAME_TAKEN");
    expect((await team(coach, "Lions", { season: "Winter" })).status).toBe(200);
    expect((await team(f.owner, "Lions", {}, f.other.root)).status).toBe(200);
    expect((await coach.client.call("PUT", `${f.o.root}/teams/${String(bears.data.id)}`, { name: "Lions" })).code).toBe("TEAM_NAME_TAKEN");
    expect((await coach.client.call("PUT", `${f.o.root}/teams/${String(lions.data.id)}`, { name: "Lions", sport: "Football" })).status).toBe(200);
  });

  it("keeps the squad without private details, and refuses people and teams of another club", async () => {
    const [ali, babu] = [await addPerson(f.o.org, "Ali"), await addPerson(f.o.org, "Babu")];
    const path = `${f.o.root}/teams/${String((await team(coach, "Eagles")).data.id)}`;
    const set = (players: object[], url = path) => coach.client.call("PUT", `${url}/players`, { players });
    expect((await set([{ personId: babu }, { personId: ali, position: "Keeper", shirtNo: 1, captain: true }])).status).toBe(200);
    const details = await member.client.get(path);
    expect(details.data).toMatchObject({ players: 2 });
    expect(details.data.squad).toEqual([
      { personId: ali, name: "Ali", memberNo: ali.slice(0, 8), position: "Keeper", shirtNo: 1, captain: true },
      { personId: babu, name: "Babu", memberNo: babu.slice(0, 8), position: "", shirtNo: null, captain: false },
    ]);
    expect(await set([{ personId: ali }, { personId: theirPerson }])).toMatchObject({ status: 422, code: "PERSON_NOT_FOUND" });
    expect((await set([{ personId: ali }, { personId: ali }])).code).toBe("INVALID_INPUT");
    expect((await coach.client.get(path)).data).toMatchObject({ players: 2 });
    expect((await set([])).status).toBe(200);
    expect((await coach.client.get(path)).data).toMatchObject({ players: 0, squad: [] });

    const theirs = String((await team(f.owner, "Theirs", {}, f.other.root)).data.id);
    const wrong = `${f.o.root}/teams/${theirs}`;
    expect((await coach.client.get(wrong)).status).toBe(404);
    expect((await coach.client.call("PUT", wrong, { name: "Taken over" })).status).toBe(404);
    expect((await set([{ personId: ali }], wrong)).status).toBe(404);
  });
});

describe("committee", () => {
  const add = (person: Person, personId: string, more: object = {}) =>
    person.client.post(`${f.o.root}/committee`, { title: "President", personId, startsOn: "2020-01-01", ...more });

  it("keeps past terms and shows who is in office today", async () => {
    const person = await addPerson(f.o.org, "Rahim");
    const id = String((await add(secretary, person)).data.id);
    const past = String((await add(secretary, person, { title: "Treasurer", startsOn: "2010-01-01", endsOn: "2011-01-01" })).data.id);
    const future = String((await add(secretary, person, { title: "Captain", startsOn: "2999-01-01" })).data.id);
    const posts = async () => Object.fromEntries((await f.o.list(member, "/committee")).map((p) => [String(p.id), p]));
    expect(await posts()).toMatchObject({ [id]: { personName: "Rahim", endsOn: null, current: true }, [past]: { current: false }, [future]: { current: false } });

    const end = (who: Person, endsOn: string, post = id, root = f.o.root) => who.client.post(`${root}/committee/${post}/end`, { endsOn });
    expect((await end(member, "2021-01-01")).code).toBe("NOT_ALLOWED");
    expect(await end(secretary, "2019-12-31")).toMatchObject({ status: 422, code: "END_BEFORE_START" });
    expect((await end(f.owner, "2021-01-01", id, f.other.root)).status).toBe(404);
    expect((await end(secretary, "2999-01-01")).status).toBe(200);
    expect(await posts()).toMatchObject({ [id]: { endsOn: "2999-01-01", current: true } });
    expect((await end(secretary, "2021-01-01")).status).toBe(200);
    expect(await posts()).toMatchObject({ [id]: { title: "President", endsOn: "2021-01-01", current: false } });
  });

  it("uses today where the club is", async () => {
    const day = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
    const [east, west] = ["Pacific/Kiritimati", "Pacific/Niue"]; // Always at least one date apart.
    const person = await addPerson(f.o.org, "Early");
    const id = (await add(secretary, person, { startsOn: day(east) })).data.id;
    const current = async (timezone: string) => {
      await env.DB.prepare("UPDATE organizations SET timezone = ? WHERE id = ?").bind(timezone, f.o.org).run();
      return (await f.o.list(member, "/committee")).find((p) => p.id === id)?.current;
    };
    expect(await current(west)).toBe(false);
    expect(await current(east)).toBe(true);
    await current("Asia/Dhaka");
  });

  it("refuses people of another club, a wrong order of dates, and people without the permission", async () => {
    const person = await addPerson(f.o.org, "Karim");
    expect((await add(secretary, theirPerson)).code).toBe("PERSON_NOT_FOUND");
    expect((await add(secretary, person, { endsOn: "2019-01-01" })).code).toBe("INVALID_INPUT");
    expect((await add(coach, person)).code).toBe("NOT_ALLOWED");
    expect((await coach.client.get(`${f.o.root}/committee`)).code).toBe("NOT_ALLOWED");
    expect(await f.other.list(f.owner, "/committee")).toEqual([]);
  });
});
