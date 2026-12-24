import { env } from "cloudflare:workers";
import { MAX_PEOPLE } from "@cop/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import { all, withMfa } from "./client";
import { openOrganization, type Person, type Row } from "./organization";

let owner: Person;
let coach: Person & { membershipId: string };
let member: Person & { membershipId: string };
let o: Awaited<ReturnType<typeof openOrganization>>;
const input = (name: string, more: object = {}) => ({ name, joinedOn: "2026-01-05", ...more });
const add = async (name: string, more: object = {}) => {
  const reply = await owner.client.post(`${o.root}/people`, input(name, more));
  expect([reply.status, reply.code]).toEqual([200, undefined]);
  return String(reply.data.id);
};
const get = async (by: Person, id: string) => (await by.client.get(`${o.root}/people/${id}`)).data;

beforeAll(async () => {
  owner = await withMfa();
  o = await openOrganization(owner);
  [coach, member] = [await o.join("coach"), await o.join("club_member")];
});

describe("the member register", () => {
  it("gives the next free number, also to two people at once", async () => {
    const ids = [await add("First"), await add("Named", { memberNo: "A-7" }), await add("Phone", { memberNo: "01715000000" }), await add("Long", { memberNo: "123456789" }), await add("Forty", { memberNo: "0040" })];
    ids.push(...(await Promise.all([add("Together"), add("Together")])));
    const numbers = await Promise.all(ids.map(async (id) => (await get(owner, id)).memberNo));
    expect(numbers.slice(0, 5)).toEqual(["1", "A-7", "01715000000", "123456789", "0040"]);
    expect(numbers.slice(5).sort()).toEqual(["41", "42"]);
    const again = await owner.client.post(`${o.root}/people`, input("Copy", { memberNo: "a-7" }));
    expect(again.code).toBe("RULE_BROKEN");
    expect(again.text).toContain("Another person has this member number.");
  });

  it("shows private fields only to managers and the person, and a club member only their own record", async () => {
    const child = await add("Child", { phone: "01700000001", contact: "Mother" });
    const linked = await add("Linked", { phone: "01700000002", membershipId: member.membershipId });
    expect((await get(owner, child)).private).toMatchObject({ phone: "01700000001", contact: "Mother" });
    expect((await get(coach, child)).private).toBeNull();
    const seen = await o.list(coach, "/people");
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.every((p) => p.private === null)).toBe(true);
    expect(await o.list(member, "/people")).toMatchObject([{ id: linked, private: { phone: "01700000002" } }]);
    expect(await get(member, linked)).toMatchObject({ private: { phone: "01700000002" }, teams: [], posts: [], attended: 0, missed: 0, outstanding: "0" });
    expect((await get(coach, linked)).outstanding).toBeNull();
    expect((await member.client.get(`${o.root}/people/${child}`)).status).toBe(403);
    expect((await member.client.post(`${o.root}/people`, input("Friend"))).status).toBe(403);
    expect((await coach.client.call("PUT", `${o.root}/people/${child}`, input("Changed", { memberNo: "1", status: "left" }))).status).toBe(403);

    const twice = await owner.client.post(`${o.root}/people`, input("Second", { membershipId: member.membershipId }));
    expect(twice.text).toContain("Another person in the register is linked to this account.");
  });

  it("remembers when someone left, and writes no private values to the audit log", async () => {
    const id = await add("Karim", { memberNo: "K1", phone: "01799999999" });
    const put = (more: object) => owner.client.call("PUT", `${o.root}/people/${id}`, input("Karim", { memberNo: "K1", phone: "01788888888", ...more }));
    expect((await put({ status: "left" })).status).toBe(200);
    const { leftOn } = await get(owner, id);
    expect(leftOn).toMatch(/^\d{4}-\d\d-\d\d$/);
    await put({ status: "active" });
    expect(await get(owner, id)).toMatchObject({ status: "active", leftOn: null, private: { phone: "01788888888" } });
    const events = await all("SELECT action, metadata_json FROM audit_events WHERE resource_id = ? ORDER BY created_at", id);
    expect(events).toMatchObject([{ action: "person.added" }, { action: "person.updated" }, { action: "person.updated" }]);
    expect(JSON.parse(String(events[1]?.metadata_json))).toEqual({ changed: ["phone", "status"], status: "left" });
    expect(JSON.stringify(events)).not.toContain("017");
  });

  it("imports everybody or nobody, and names the wrong rows", async () => {
    const before = (await o.list(owner, "/people")).length;
    const send = (people: object[]) => owner.client.post(`${o.root}/people/import`, { people });
    const wrong = await send([input("One", { memberNo: "k1" }), input("Two"), input("Three", { memberNo: "x9" }), input("Four", { memberNo: "X9" })]);
    expect(wrong.status).toBe(422);
    expect(Object.keys((JSON.parse(wrong.text) as { error: { fields: object } }).error.fields)).toEqual(["people.0.memberNo", "people.3.memberNo"]);
    expect((await send([input("Fine"), input("No date", { joinedOn: "" })])).text).toContain("people.1.joinedOn");
    expect(await o.list(owner, "/people")).toHaveLength(before);
    expect((await send([input("Two"), input("Five hundred", { memberNo: "500" }), input("Three")])).data).toEqual({ created: 3 });
    const numbers = new Map((await o.list(owner, "/people")).map((p) => [p.name, p.memberNo]));
    expect([numbers.get("Two"), numbers.get("Five hundred"), numbers.get("Three")]).toEqual(["501", "500", "502"]);
  });

  it("never lets someone add, link, unlink or change their own record", async () => {
    const secretary = await o.join("secretary");
    const put = (by: Person, id: string, more: object) => by.client.call("PUT", `${o.root}/people/${id}`, input("Self", { memberNo: "S1", status: "active", ...more }));
    const membershipId = secretary.membershipId;
    expect((await secretary.client.post(`${o.root}/people`, input("Self", { membershipId }))).code).toBe("OWN_PERSON");
    const id = await add("Self", { memberNo: "S1" });
    expect((await put(secretary, id, { membershipId })).code).toBe("OWN_PERSON");
    expect((await put(owner, id, { membershipId })).status).toBe(200);
    expect((await put(secretary, id, { membershipId: null })).code).toBe("OWN_PERSON");
    expect((await put(secretary, id, { membershipId, phone: "1" })).code).toBe("OWN_PERSON");
    expect((await get(secretary, id)).private).toMatchObject({ membershipId });
  });

  it("asks for a fresh sign-in check only when the linked account changes", async () => {
    const manager = await o.join("secretary");
    const linked = await o.join("club_member");
    const id = await add("Fresh", { memberNo: "F1" });
    await env.DB.prepare("UPDATE sessions SET verified_at = 1 WHERE user_id = (SELECT id FROM users WHERE email = ?)").bind(manager.email).run();
    const put = (more: object) => manager.client.call("PUT", `${o.root}/people/${id}`, input("Fresh", { memberNo: "F1", status: "active", ...more }));
    expect((await put({ phone: "1" })).status).toBe(200);
    expect((await put({ membershipId: linked.membershipId })).code).toBe("STEP_UP_REQUIRED");
    expect((await manager.client.post(`${o.root}/people`, input("New", { membershipId: linked.membershipId }))).code).toBe("STEP_UP_REQUIRED");
    expect((await manager.client.post(`${o.root}/people`, input("New"))).status).toBe(200);
  });

  it("can't be replaced in the database", async () => {
    await add("Kept", { memberNo: "KEEP" });
    const replace = (id: string, no: string, link: string) =>
      env.DB.prepare(`INSERT OR REPLACE INTO people (org_id, id, member_no, name, joined_on, membership_id, created_at) SELECT org_id, ${id}, ${no}, 'Other', joined_on, ${link}, 0 FROM people WHERE org_id = ? AND membership_id = ?`)
        .bind(o.org, member.membershipId).run();
    await expect(replace("id", "'N1'", "NULL")).rejects.toThrow("people are kept");
    await expect(replace("'n'", "'keep'", "NULL")).rejects.toThrow("member number used");
    await expect(replace("'n'", "'N1'", "membership_id")).rejects.toThrow("account linked");
  });

  it("holds up to MAX_PEOPLE people", async () => {
    const boss = await withMfa();
    const full = await openOrganization(boss);
    const send = (count: number) => boss.client.post(`${full.root}/people/import`, { people: Array.from({ length: count }, () => input("Someone")) });
    for (let left = MAX_PEOPLE - 1; left > 0; left -= 300) expect((await send(Math.min(left, 300))).status).toBe(200);
    const refused = await send(2);
    expect([refused.status, refused.code]).toEqual([409, "PLAN_LIMIT_REACHED"]);
    expect(refused.text).toContain("1,000 people");
    const one = () => boss.client.post(`${full.root}/people`, input("Last"));
    expect((await one()).status).toBe(200);
    expect((await one()).code).toBe("PLAN_LIMIT_REACHED");
    expect(await full.list(boss, "/people")).toHaveLength(MAX_PEOPLE);
  });

  it("keeps organizations apart", async () => {
    const other = await withMfa();
    const theirs = await openOrganization(other);
    const id = await add("Ours");
    expect(await theirs.list(other, "/people")).toEqual([] as Row[]);
    expect((await other.client.get(`${theirs.root}/people/${id}`)).status).toBe(404);
    expect((await other.client.get(`${o.root}/people/${id}`)).status).toBe(404);
    expect((await other.client.call("PUT", `${theirs.root}/people/${id}`, input("Stolen", { memberNo: "1", status: "active" }))).status).toBe(404);
    expect((await other.client.post(`${theirs.root}/people`, input("Spy", { membershipId: member.membershipId }))).code).toBe("UNKNOWN_MEMBER");
  });
});
