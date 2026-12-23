import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createOrganization } from "../src/modules/organizations/service";
import { all, withMfa } from "./client";

type Person = Awaited<ReturnType<typeof withMfa>> & { membershipId: string; userId: string };
let org: string;
let owner: Person;

const userId = async (email: string) => String((await all("SELECT id FROM users WHERE email = ?", email))[0]?.id);
const url = (path = "", orgId = org) => `/organizations/${orgId}/approvals${path}`;

async function member(role: string): Promise<Person> {
  const person = await withMfa();
  const [id, membershipId] = [await userId(person.email), crypto.randomUUID()];
  await env.DB.batch([
    env.DB.prepare("INSERT INTO memberships (org_id, id, user_id, status, joined_at) VALUES (?, ?, ?, 'active', 1)").bind(org, membershipId, id),
    env.DB.prepare("INSERT INTO membership_roles (org_id, id, membership_id, role_id, scope_type) VALUES (?, ?, ?, ?, 'organization')").bind(org, crypto.randomUUID(), membershipId, role),
  ]);
  return { ...person, membershipId, userId: id };
}
const requestMfaRule = async (person: Person) => String((await person.client.post(url("/security"), { requireMfa: true })).data.id);
const approve = (person: Person, id: string, onBehalfOf: string | null = null) => person.client.post(url(`/${id}/decide`), { decision: "approve", onBehalfOf });
const mfaRule = async () => (await all("SELECT require_mfa FROM organizations WHERE id = ?", org))[0]?.require_mfa;
const step = (requiredCount: number, roleId: string | null = null) => ({ roleId, requiredCount });
/** Sets a policy the proper way, through its own approval. */
async function setPolicy(by: Person, approver: Person, steps: unknown[]) {
  const { data } = await by.client.post(url("/policies"), { operation: "organization_security", tiers: [{ upTo: null, steps }] });
  expect((await approve(approver, String(data.id))).data.status).toBe("approved");
}
const delegate = (from: Person, to: Person) =>
  from.client.post(url("/delegations"), { toMembershipId: to.membershipId, startsAt: new Date(Date.now() - 1000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString() });

beforeEach(async () => {
  const person = await withMfa();
  const id = await userId(person.email);
  const created = await createOrganization(env.DB, { requestId: "t", ip: null }, { name: "Test", slug: crypto.randomUUID(), ownerId: id });
  org = created.orgId;
  owner = { ...person, membershipId: created.membershipId, userId: id };
});

describe("independent approval", () => {
  it("never lets the only owner approve their own request", async () => {
    const id = await requestMfaRule(owner);
    expect((await approve(owner, id)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    expect(await mfaRule()).toBe(0);
    // The database refuses it too, whatever the code does.
    await expect(
      env.DB.prepare("INSERT INTO approval_decisions (org_id, id, request_id, step_no, actor_id, authority_id, decision, reason, created_at) VALUES (?, 'x', ?, 0, ?, ?, 'approve', '', 1)")
        .bind(org, id, owner.userId, owner.userId).run(),
    ).rejects.toThrow(/creator cannot decide/);
  });

  it("applies the change with the approval, once", async () => {
    const second = await member("owner");
    const id = await requestMfaRule(owner);
    expect((await approve(second, id)).data.status).toBe("approved");
    expect(await mfaRule()).toBe(1);
    expect((await approve(await member("owner"), id)).code).toBe("ALREADY_DECIDED");
  });

  it("does not let a creator decide through a delegation, in either direction", async () => {
    const second = await member("owner");
    const id = await requestMfaRule(owner);
    await delegate(second, owner);
    await delegate(owner, second);
    expect((await approve(owner, id, second.membershipId)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    expect((await approve(second, id, owner.membershipId)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
  });

  it("rejects with a reason, and changes nothing", async () => {
    const second = await member("owner");
    const id = await requestMfaRule(owner);
    expect((await second.client.post(url(`/${id}/decide`), { decision: "reject" })).code).toBe("INVALID_INPUT");
    expect((await second.client.post(url(`/${id}/decide`), { decision: "reject", reason: "Not now" })).data.status).toBe("rejected");
    expect(await mfaRule()).toBe(0);
  });

  it("refuses people without the permission, and other organizations", async () => {
    const id = await requestMfaRule(owner);
    expect((await approve(await member("administrator"), id)).code).toBe("NOT_ALLOWED");
    const outsider = await withMfa();
    expect((await outsider.client.post(url(`/${id}/decide`), { decision: "approve" })).status).toBe(404);
    const theirs = await createOrganization(env.DB, { requestId: "t", ip: null }, { name: "B", slug: crypto.randomUUID(), ownerId: await userId(outsider.email) });
    expect((await outsider.client.post(url(`/${id}/decide`, theirs.orgId), { decision: "approve" })).status).toBe(404);
  });

  it("lets only the creator cancel", async () => {
    const second = await member("owner");
    const id = await requestMfaRule(owner);
    expect((await second.client.post(url(`/${id}/cancel`))).status).toBe(404);
    expect((await owner.client.post(url(`/${id}/cancel`))).status).toBe(200);
    expect((await approve(second, id)).code).toBe("ALREADY_DECIDED");
  });
});

describe("policies", () => {
  it("cannot be changed by one person", async () => {
    const change = { operation: "organization_security", tiers: [{ upTo: null, steps: [step(2)] }] };
    const { data } = await owner.client.post(url("/policies"), change);
    expect((await approve(owner, String(data.id))).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    expect(await all("SELECT 1 FROM approval_policies WHERE org_id = ?", org)).toEqual([]);
  });

  it("keeps the steps a request started with when the policy changes later", async () => {
    const second = await member("owner");
    await setPolicy(owner, second, [step(2)]);
    const id = await requestMfaRule(owner);
    await setPolicy(owner, second, [step(1)]);
    expect((await approve(second, id)).data.status).toBe("pending");
  });

  it("one person cannot complete two steps", async () => {
    const [second, third] = [await member("owner"), await member("owner")];
    await setPolicy(owner, second, [step(1), step(1)]);
    const id = await requestMfaRule(owner);
    expect((await approve(second, id)).data.status).toBe("pending");
    expect((await approve(second, id)).code).toBe("ALREADY_COUNTED");
    await delegate(second, third);
    expect((await approve(third, id, second.membershipId)).code).toBe("ALREADY_COUNTED");
    expect((await approve(third, id)).data.status).toBe("approved");
  });

  it("counts simultaneous approvals correctly", async () => {
    const people = [await member("owner"), await member("owner"), await member("owner")] as const;
    await setPolicy(owner, people[0], [step(2)]);
    const id = await requestMfaRule(owner);
    const results = await Promise.all(people.map((p) => approve(p, id)));
    expect(results.filter((r) => r.data.status === "approved")).toHaveLength(1);
    expect(results.filter((r) => r.code === "ALREADY_DECIDED")).toHaveLength(1);
    expect(await all("SELECT 1 FROM approval_decisions WHERE request_id = ?", id)).toHaveLength(2);
  });

  it("needs the role a step names, and a role that exists", async () => {
    const second = await member("owner");
    await setPolicy(owner, second, [step(1, "finance_manager")]);
    expect((await approve(second, await requestMfaRule(owner))).code).toBe("WRONG_ROLE");
    const bad = { operation: "organization_security", tiers: [{ upTo: null, steps: [step(1, "missing")] }] };
    expect((await owner.client.post(url("/policies"), bad)).code).toBe("UNKNOWN_ROLE");
  });
});

it("keeps a role that the policy in force uses, and lets it go once the policy changes", async () => {
  const second = await member("owner");
  const roles = `/organizations/${org}/permissions/roles`;
  const { data } = await owner.client.post(roles, { name: "Checker", rules: [{ permission: "approval_policy.approve", effect: "allow" }] });
  const remove = () => owner.client.call("DELETE", `${roles}/${String(data.id)}`);
  await setPolicy(owner, second, [step(1, String(data.id))]);
  expect((await remove()).code).toBe("ROLE_IN_USE");
  await setPolicy(owner, second, [step(1)]);
  expect((await remove()).status).toBe(200);
});

describe("delegation", () => {
  it("works only for its time and only while the delegator still has the authority", async () => {
    const [second, helper] = [await member("owner"), await member("read_only")];
    const id = await requestMfaRule(owner);
    expect((await approve(helper, id, second.membershipId)).code).toBe("NOT_DELEGATED");
    const seen = async () => ((await helper.client.get(url())).data as unknown as unknown[]).length;
    const before = await seen();
    await delegate(second, helper);
    expect(await seen()).toBeGreaterThan(before);
    expect((await helper.client.get(url("/delegations"))).data).toMatchObject([{ fromMembershipId: second.membershipId }]);
    await env.DB.prepare("UPDATE membership_roles SET role_id = 'read_only' WHERE membership_id = ?").bind(second.membershipId).run();
    expect((await approve(helper, id, second.membershipId)).code).toBe("NOT_ALLOWED");
    await env.DB.prepare("UPDATE membership_roles SET role_id = 'owner' WHERE membership_id = ?").bind(second.membershipId).run();
    await env.DB.prepare("UPDATE approval_delegations SET ends_at = 1").run();
    expect((await approve(helper, id, second.membershipId)).code).toBe("NOT_DELEGATED");
    await env.DB.prepare("UPDATE approval_delegations SET ends_at = ?").bind(Date.now() + 60_000).run();
    expect((await approve(helper, id, second.membershipId)).data.status).toBe("approved");
  });
});

it("keeps requests, decisions and policies unchanged in the database", async () => {
  const second = await member("owner");
  const id = await requestMfaRule(owner);
  const run = (sql: string) => env.DB.prepare(sql).bind(id).run();
  await expect(run("UPDATE approval_requests SET payload_json = '{}' WHERE id = ?")).rejects.toThrow(/request is fixed/);
  await expect(run("UPDATE approval_requests SET created_by = 'x' WHERE id = ?")).rejects.toThrow(/request is fixed/);
  await approve(second, id);
  await expect(run("UPDATE approval_requests SET status = 'pending' WHERE id = ?")).rejects.toThrow(/request is fixed/);
  await expect(run("UPDATE approval_decisions SET decision = 'reject' WHERE request_id = ?")).rejects.toThrow(/append-only/);
  await expect(run("DELETE FROM approval_decisions WHERE request_id = ?")).rejects.toThrow(/append-only/);
});
