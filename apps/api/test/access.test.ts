import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createOrganization } from "../src/modules/organizations/service";
import { all, signedIn, withMfa } from "./client";

type Person = Awaited<ReturnType<typeof withMfa>> & { membershipId: string };
let org: string;
let owner: Person;

const userId = async (email: string) => String((await all("SELECT id FROM users WHERE email = ?", email))[0]?.id);
const newOrg = async (email: string) =>
  createOrganization(env.DB, { requestId: "test", ip: null }, { name: "Test", slug: crypto.randomUUID(), ownerId: await userId(email) });

async function join(orgId: string, email: string, role?: string): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO memberships (org_id, id, user_id, status, joined_at) VALUES (?, ?, ?, 'active', 1)")
    .bind(orgId, id, await userId(email)).run();
  if (role) {
    await env.DB.prepare("INSERT INTO membership_roles (org_id, id, membership_id, role_id, scope_type) VALUES (?, ?, ?, ?, 'organization')")
      .bind(orgId, crypto.randomUUID(), id, role).run();
  }
  return id;
}
async function member(role?: string): Promise<Person> {
  const person = await withMfa();
  return { ...person, membershipId: await join(org, person.email, role) };
}
const url = (path: string, orgId = org) => `/organizations/${orgId}/permissions${path}`;
const grant = { permission: "fund.read", effect: "allow", reason: "Needed for testing" };

beforeEach(async () => {
  const person = await withMfa();
  const created = await newOrg(person.email);
  org = created.orgId;
  owner = { ...person, membershipId: created.membershipId };
});

describe("organization access", () => {
  it("hides other organizations, and stops ended members and suspended organizations", async () => {
    const stranger = await withMfa();
    const { orgId: theirs } = await newOrg(stranger.email);
    expect((await owner.client.get(url("/roles", theirs))).status).toBe(404);
    expect((await owner.client.get(url("/roles", "missing"))).status).toBe(404);

    const auditor = await member("auditor");
    expect((await auditor.client.get(url("/roles"))).status).toBe(200);
    await env.DB.prepare("UPDATE memberships SET status = 'suspended' WHERE id = ?").bind(auditor.membershipId).run();
    expect((await auditor.client.get(url("/roles"))).status).toBe(404);
    await env.DB.prepare("UPDATE organizations SET status = 'suspended' WHERE id = ?").bind(org).run();
    expect((await owner.client.get(url("/roles"))).code).toBe("ORGANIZATION_SUSPENDED");
  });

  it("cannot use a member or role ID from another organization", async () => {
    const stranger = await withMfa();
    const theirs = await newOrg(stranger.email);
    expect((await owner.client.get(url(`/members/${theirs.membershipId}`))).status).toBe(404);
    expect((await owner.client.post(url(`/members/${theirs.membershipId}/grants`), grant)).status).toBe(404);
    const { data } = await stranger.client.post(url("/roles", theirs.orgId), { name: "Theirs", rules: [] });
    const target = await member();
    expect((await owner.client.post(url(`/members/${target.membershipId}/roles`), { roleId: data.id })).status).toBe(404);
    // The database refuses it too.
    await expect(
      env.DB.prepare("INSERT INTO membership_roles (org_id, id, membership_id, role_id, scope_type) VALUES (?, 'x', ?, ?, 'organization')")
        .bind(org, target.membershipId, data.id).run(),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it("needs 2FA from everyone when the organization asks, and otherwise from nobody", async () => {
    const { client, email } = await signedIn();
    const id = await join(org, email, "shareholder");
    expect((await client.get(url("/me"))).status).toBe(200);
    await env.DB.prepare("UPDATE organizations SET require_mfa = 1 WHERE id = ?").bind(org).run();
    expect((await client.get(url("/me"))).code).toBe("MFA_SETUP_REQUIRED");
    await env.DB.prepare("UPDATE organizations SET require_mfa = 0 WHERE id = ?").bind(org).run();
    await env.DB.prepare("UPDATE membership_roles SET role_id = 'owner' WHERE membership_id = ?").bind(id).run();
    expect((await client.get(url("/me"))).status).toBe(200);
    expect(await all("SELECT require_mfa FROM organizations WHERE id = ?", (await newOrg(email)).orgId)).toEqual([{ require_mfa: 0 }]);
  });
});

describe("roles and grants", () => {
  it("creates a custom role with a parent, gives it, and applies its deny at once", async () => {
    const target = await member();
    expect((await target.client.get(url("/roles"))).code).toBe("NOT_ALLOWED");
    const { data: role } = await owner.client.post(url("/roles"), {
      name: "Junior auditor", parentRoleId: "auditor", rules: [{ permission: "audit_log.read", effect: "deny" }],
    });
    expect((await owner.client.post(url(`/members/${target.membershipId}/roles`), { roleId: role.id })).status).toBe(200);
    expect((await target.client.get(url("/roles"))).status).toBe(200);
    const rules = (await target.client.get(url("/me"))).data as unknown as { permission: string; effect: string }[];
    expect(rules.filter((r) => r.permission === "audit_log.read").map((r) => r.effect).sort()).toEqual(["allow", "deny"]);

    await owner.client.post(url(`/members/${target.membershipId}/grants`), { ...grant, permission: "role.read", effect: "deny" });
    expect((await target.client.get(url("/roles"))).code).toBe("NOT_ALLOWED");
    expect(await all("SELECT action FROM audit_events WHERE org_id = ? AND result = 'denied'", org)).toHaveLength(2);
    expect((await all("SELECT action FROM audit_events WHERE org_id = ? AND actor_id = ?", org, await userId(owner.email))).map((e) => e.action).sort())
      .toEqual(["grant.added", "organization.created", "role.assigned", "role.created"]);
  });

  it("ends temporary access when it expires", async () => {
    const target = await member();
    const soon = new Date(Date.now() + 60_000).toISOString();
    await owner.client.post(url(`/members/${target.membershipId}/grants`), { ...grant, permission: "role.read", expiresAt: soon });
    expect((await target.client.get(url("/roles"))).status).toBe(200);
    await env.DB.prepare("UPDATE permission_grants SET expires_at = 1 WHERE membership_id = ?").bind(target.membershipId).run();
    expect((await target.client.get(url("/roles"))).code).toBe("NOT_ALLOWED");
    const past = await owner.client.post(url(`/members/${target.membershipId}/grants`), { ...grant, expiresAt: "2020-01-01T00:00:00Z" });
    expect(past.code).toBe("INVALID_INPUT");
  });

  it("stops an administrator from giving more than they have, or touching an owner", async () => {
    const admin = await member("administrator");
    const target = await member();
    const give = (roleId: string) => admin.client.post(url(`/members/${target.membershipId}/roles`), { roleId });
    expect((await give("owner")).code).toBe("CANNOT_GIVE");
    expect((await give("finance_manager")).code).toBe("CANNOT_GIVE");
    expect((await give("shareholder")).status).toBe(200);
    expect((await give("read_only")).status).toBe(200);
    expect((await admin.client.post(url(`/members/${target.membershipId}/grants`), { ...grant, permission: "withdrawal.approve" })).code).toBe("CANNOT_GIVE");
    const role = { name: "Sneaky", rules: [{ permission: "distribution.approve", effect: "allow" }] };
    expect((await admin.client.post(url("/roles"), role)).code).toBe("CANNOT_GIVE");
    const deny = { ...grant, permission: "role.manage", effect: "deny" };
    expect((await admin.client.post(url(`/members/${owner.membershipId}/grants`), deny)).code).toBe("CANNOT_GIVE");
  });

  it("stops an administrator from locking out an owner through a shared role", async () => {
    const admin = await member("administrator");
    const second = await member("owner");
    const { data: role } = await owner.client.post(url("/roles"), { name: "Readers", rules: [{ permission: "fund.read", effect: "allow" }] });
    await owner.client.post(url(`/members/${second.membershipId}/roles`), { roleId: role.id });
    const change = { name: "Readers", rules: [{ permission: "role.manage", effect: "deny" }] };
    expect((await admin.client.call("PUT", url(`/roles/${String(role.id)}`), change)).code).toBe("CANNOT_GIVE");
  });

  it("stops everyone from changing their own access", async () => {
    expect((await owner.client.post(url(`/members/${owner.membershipId}/grants`), grant)).code).toBe("OWN_RECORD");
  });

  it("keeps at least one owner when two remove each other at the same moment", async () => {
    const second = await member("owner");
    const assignment = async (id: string) => String((await all("SELECT id FROM membership_roles WHERE membership_id = ?", id))[0]?.id);
    const [a, b] = [await assignment(owner.membershipId), await assignment(second.membershipId)];
    await Promise.all([
      owner.client.call("DELETE", url(`/members/${second.membershipId}/roles/${b}`)),
      second.client.call("DELETE", url(`/members/${owner.membershipId}/roles/${a}`)),
    ]);
    expect((await all("SELECT 1 FROM membership_roles WHERE org_id = ? AND role_id = 'owner'", org)).length).toBe(1);
  });

  it("protects built-in roles and roles in use", async () => {
    expect((await owner.client.call("DELETE", url("/roles/owner"))).code).toBe("BUILT_IN_ROLE");
    const input = { name: "Helper", rules: [] };
    const { data: role } = await owner.client.post(url("/roles"), input);
    expect((await owner.client.post(url("/roles"), input)).code).toBe("NAME_TAKEN");
    const target = await member();
    await owner.client.post(url(`/members/${target.membershipId}/roles`), { roleId: role.id });
    expect((await owner.client.call("DELETE", url(`/roles/${String(role.id)}`))).code).toBe("ROLE_IN_USE");
  });

  it("needs a recent 2FA code", async () => {
    await env.DB.prepare("UPDATE sessions SET verified_at = 1 WHERE user_id = ?").bind(await userId(owner.email)).run();
    expect((await owner.client.post(url("/roles"), { name: "Late", rules: [] })).code).toBe("STEP_UP_REQUIRED");
    expect((await owner.client.get(url("/roles"))).status).toBe(200);
  });
});
