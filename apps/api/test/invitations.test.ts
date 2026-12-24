import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { all, Client, signedIn, withMfa } from "./client";
import { openOrganization, type Person } from "./organization";

let owner: Person;
let o: Awaited<ReturnType<typeof openOrganization>>;
beforeEach(async () => {
  owner = await withMfa();
  o = await openOrganization(owner);
});

const soon = (days = 1) => new Date(Date.now() + days * 86_400_000).toISOString();
const create = (by: Person, body: object = {}) => by.client.post(`${o.root}/invitations`, { expiresAt: soon(), ...body });
const link = async (body: object = {}, by = owner) => {
  const { data } = await create(by, body);
  return { id: String(data.id), token: String(data.url).split("/join#token=")[1] ?? "" };
};
const accept = (person: { client: Client }, token: string) => person.client.post("/invitations/accept", { token });
const myRoles = async (person: { client: Client }) => ((await person.client.get(`${o.root}/permissions/me`)).data as unknown as { permission: string }[]).map((r) => r.permission);
const statuses = async () => (await o.list(owner, "/invitations")).map((i) => i.status);

it("lets a signed-in person join with the role of the link, once", async () => {
  const { token } = await link({ roleId: "read_only" });
  expect(token.length).toBeGreaterThan(40);
  expect(JSON.stringify([await all("SELECT * FROM invitations"), await all("SELECT * FROM audit_events"), await o.list(owner, "/invitations")])).not.toContain(token);
  const [guest, late] = [await signedIn(), await signedIn()];
  expect((await new Client().post("/invitations/accept", { token })).status).toBe(401);
  expect((await guest.client.post("/invitations/view", { token })).data).toMatchObject({ organizationName: "Test", roleName: "Read-only" });
  expect((await accept(guest, token)).data).toEqual({ organizationId: o.org });
  expect(await myRoles(guest)).toEqual(["report.read"]);
  expect((await accept(late, token)).code).toBe("INVALID_LINK");
  expect(await statuses()).toEqual(["used"]);
  expect(await all("SELECT json_extract(metadata_json, '$.createdBy') AS by FROM audit_events WHERE org_id = ? AND action = 'invitation.accepted'", o.org)).toHaveLength(1);
});

it("holds the use limit when people join at the same moment, and does not count a member again", async () => {
  const { token } = await link({ maxUses: 2 });
  const guests = await Promise.all([signedIn(), signedIn(), signedIn()]);
  const results = await Promise.all(guests.map((g) => accept(g, token)));
  expect(results.map((r) => r.status).sort()).toEqual([200, 200, 400]);
  const { token: second } = await link({ maxUses: 2 });
  const winner = guests[results.findIndex((r) => r.status === 200)]!;
  expect((await accept(winner, second)).code).toBe("ALREADY_MEMBER");
  expect(await all("SELECT uses FROM invitations WHERE org_id = ? ORDER BY created_at, rowid", o.org)).toEqual([{ uses: 2 }, { uses: 0 }]);
});

it("stops when it expires, is revoked, or the organization is suspended", async () => {
  const guest = await signedIn();
  const [old, stopped, last] = [await link(), await link(), await link()];
  await env.DB.prepare("UPDATE invitations SET expires_at = 1 WHERE id = ?").bind(old.id).run();
  expect((await owner.client.post(`${o.root}/invitations/${stopped.id}/revoke`)).status).toBe(200);
  expect((await owner.client.post(`${o.root}/invitations/${stopped.id}/revoke`)).status).toBe(404);
  expect((await create(owner, { expiresAt: soon(31) })).code).toBe("INVALID_INPUT");
  expect((await create(owner, { expiresAt: "2020-01-01T00:00:00Z" })).code).toBe("INVALID_INPUT");
  await env.DB.prepare("UPDATE organizations SET status = 'suspended' WHERE id = ?").bind(o.org).run();
  for (const token of [old.token, stopped.token, last.token, "invented"]) {
    expect((await accept(guest, token)).code).toBe("INVALID_LINK");
    expect((await guest.client.post("/invitations/view", { token })).code).toBe("INVALID_LINK");
  }
});

it("does not bring back someone suspended or removed", async () => {
  const { token } = await link({ maxUses: 5, roleId: "administrator" });
  for (const status of ["suspended", "ended"]) {
    const person = await o.join();
    await owner.client.post(`${o.root}/memberships/${person.membershipId}/status`, { status, reason: "Left" });
    expect((await accept(person, token)).code).toBe("MEMBERSHIP_CLOSED");
    expect((await person.client.get(o.root)).status).toBe(404);
    expect(await all("SELECT status FROM memberships WHERE id = ?", person.membershipId)).toEqual([{ status }]);
  }
});

it("needs permission, gives only what its creator can give, and ends with them", async () => {
  const [admin, reader, officer] = [await o.join("administrator"), await o.join("read_only"), await o.join("compliance_officer")];
  expect((await create(reader)).code).toBe("NOT_ALLOWED");
  expect((await create(admin, { roleId: "owner" })).code).toBe("CANNOT_GIVE");
  expect((await create(admin, { roleId: "missing" })).status).toBe(404);
  expect((await create(officer, { roleId: "shareholder" })).code).toBe("NOT_ALLOWED");
  expect((await create(officer)).status).toBe(200);
  const { token } = await link({ roleId: "read_only", maxUses: 5 }, admin);
  await env.DB.prepare("UPDATE membership_roles SET role_id = 'read_only' WHERE membership_id = ?").bind(admin.membershipId).run();
  const guest = await signedIn();
  expect((await accept(guest, token)).code).toBe("INVALID_LINK");
  await env.DB.prepare("UPDATE membership_roles SET role_id = 'administrator' WHERE membership_id = ?").bind(admin.membershipId).run();
  await env.DB.prepare("UPDATE memberships SET status = 'suspended' WHERE id = ?").bind(admin.membershipId).run();
  expect((await accept(guest, token)).code).toBe("INVALID_LINK");
  await env.DB.prepare("UPDATE memberships SET status = 'active' WHERE id = ?").bind(admin.membershipId).run();
  expect((await accept(guest, token)).status).toBe(200);
});

it("does not get around an approval policy that asks for more people", async () => {
  const { token } = await link();
  const tiers = [{ upTo: null, steps: [{ roleId: null, requiredCount: 2, deadlineHours: null }] }];
  await env.DB.prepare("INSERT INTO approval_policies (org_id, operation, version, tiers_json, request_id, created_at) VALUES (?, 'membership_application', 1, ?, 'test', 1)").bind(o.org, JSON.stringify(tiers)).run();
  expect((await create(owner)).code).toBe("POLICY_NEEDS_APPROVAL");
  expect((await accept(await signedIn(), token)).code).toBe("INVALID_LINK");
});

it("keeps organizations apart, needs a recent check, and survives a deleted role", async () => {
  const other = await withMfa();
  const theirs = await openOrganization(other, "Theirs");
  const { id } = await link();
  expect((await other.client.post(`${theirs.root}/invitations/${id}/revoke`)).status).toBe(404);
  expect(await theirs.list(other, "/invitations")).toEqual([]);
  const { data: role } = await owner.client.post(`${o.root}/permissions/roles`, { name: "Helper", rules: [] });
  expect((await other.client.post(`${theirs.root}/invitations`, { expiresAt: soon(), roleId: role.id })).status).toBe(404);
  const { token } = await link({ roleId: role.id });
  expect((await owner.client.call("DELETE", `${o.root}/permissions/roles/${String(role.id)}`)).status).toBe(200);
  expect((await accept(await signedIn(), token)).code).toBe("INVALID_LINK");
  await env.DB.prepare("UPDATE sessions SET verified_at = 1 WHERE user_id = (SELECT id FROM users WHERE email = ?)").bind(owner.email).run();
  expect((await create(owner)).code).toBe("STEP_UP_REQUIRED");
});
