import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { all, signedIn, withMfa } from "./client";

type Person = Awaited<ReturnType<typeof withMfa>>;
let owner: Person;
let org: string;
let slug: string;

const newSlug = () => `org-${crypto.randomUUID().slice(0, 8)}`;
const create = async (person: Person, name = "Test") => {
  slug = newSlug();
  return String((await person.client.post("/organizations", { name, slug })).data.id);
};
const list = async (person: Person, path: string) => (await person.client.get(path)).data as unknown as Record<string, unknown>[];
const apply = async (person: { client: Person["client"] }) => String((await person.client.post("/membership-applications", { slug, message: "Please add me" })).data.id);
const applicationOf = async (id: string) => (await list(owner, `/organizations/${org}/membership-applications`)).find((a) => a.id === id);
const decide = (person: Person, requestId: unknown, body: object) => person.client.post(`/organizations/${org}/approvals/${String(requestId)}/decide`, body);
const memberId = async (email: string) => String((await list(owner, `/organizations/${org}/memberships`)).find((m) => m.email === email)?.id);

async function join(role?: string): Promise<Person & { membershipId: string }> {
  const person = await withMfa();
  const application = await applicationOf(await apply(person));
  expect((await decide(owner, application?.approvalRequestId, { decision: "approve" })).data.status).toBe("approved");
  const membershipId = await memberId(person.email);
  if (role) await owner.client.post(`/organizations/${org}/permissions/members/${membershipId}/roles`, { roleId: role });
  return { ...person, membershipId };
}
const setStatus = (by: Person, id: string, status: string) => by.client.post(`/organizations/${org}/memberships/${id}/status`, { status, reason: "Testing" });

beforeEach(async () => {
  owner = await withMfa();
  org = await create(owner);
});

describe("organizations", () => {
  it("lets one person belong to several with different roles", async () => {
    const second = await join("read_only");
    const theirs = await create(second, "Theirs");
    expect((await list(second, "/organizations")).map((o) => o.name).sort()).toEqual(["Test", "Theirs"]);
    expect((await second.client.get(`/organizations/${theirs}/memberships`)).status).toBe(200);
    expect((await second.client.get(`/organizations/${org}/memberships`)).code).toBe("NOT_ALLOWED");
  });

  it("refuses a taken short name, a bad timezone, and changes without permission", async () => {
    expect((await owner.client.post("/organizations", { name: "Copy", slug })).code).toBe("SLUG_TAKEN");
    expect((await owner.client.post("/organizations", { name: "Bad", slug: newSlug(), timezone: "Mars/Base" })).code).toBe("INVALID_INPUT");
    const reader = await join("read_only");
    const change = { name: "New name", timezone: "Asia/Dhaka", kind: "investment", features: ["investing"] };
    expect((await reader.client.call("PUT", `/organizations/${org}`, change)).code).toBe("NOT_ALLOWED");
    expect((await owner.client.call("PUT", `/organizations/${org}`, change)).status).toBe(200);
    expect((await owner.client.get(`/organizations/${org}`)).data.name).toBe("New name");
  });
});

describe("applications", () => {
  it("goes from question to answer to approval, and gives no role or shareholding", async () => {
    const person = await signedIn();
    const id = await apply(person);
    expect((await person.client.post("/membership-applications", { slug, message: "Again" })).code).toBe("ALREADY_APPLIED");
    await owner.client.post(`/organizations/${org}/membership-applications/${id}/request-information`, { message: "Who invited you?" });
    expect((await person.client.post(`/membership-applications/${id}/answer`, { message: "Rahim" })).status).toBe(200);
    expect((await person.client.post(`/membership-applications/${id}/answer`, { message: "Again" })).code).toBe("NO_QUESTION");
    const application = await applicationOf(id);
    expect(application).toMatchObject({ status: "submitted", messages: [{ fromApplicant: true }, { fromApplicant: false }, { fromApplicant: true, body: "Rahim" }] });

    expect((await person.client.get(`/organizations/${org}`)).status).toBe(404);
    await decide(owner, application?.approvalRequestId, { decision: "approve" });
    expect((await person.client.get(`/organizations/${org}`)).status).toBe(200);
    expect((await person.client.get(`/organizations/${org}/permissions/me`)).data).toEqual([]);
    expect((await person.client.post("/membership-applications", { slug, message: "Again" })).code).toBe("ALREADY_MEMBER");
    const mails = (await all("SELECT payload_json FROM outbox")).map((m) => String(m.payload_json)).filter((m) => m.includes(person.email));
    expect(mails.some((m) => m.includes("was approved"))).toBe(true);
  });

  it("can be rejected, then tried again, and withdrawn only by the applicant", async () => {
    const [person, stranger] = [await withMfa(), await withMfa()];
    const first = await applicationOf(await apply(person));
    await decide(owner, first?.approvalRequestId, { decision: "reject", reason: "Not enough detail" });
    expect((await list(person, "/membership-applications"))[0]?.status).toBe("rejected");
    const id = await apply(person);
    expect((await stranger.client.post(`/membership-applications/${id}/withdraw`)).status).toBe(404);
    const second = await applicationOf(id);
    expect((await person.client.post(`/membership-applications/${id}/withdraw`)).status).toBe(200);
    expect((await decide(owner, second?.approvalRequestId, { decision: "approve" })).code).toBe("ALREADY_DECIDED");
    expect((await person.client.get(`/organizations/${org}`)).status).toBe(404);
  });
});

describe("members", () => {
  it("stops a suspended member at once and restores their role", async () => {
    const reader = await join("auditor");
    const path = `/organizations/${org}/memberships`;
    expect((await reader.client.get(path)).status).toBe(200);
    await setStatus(owner, reader.membershipId, "suspended");
    expect((await reader.client.get(path)).status).toBe(404);
    await setStatus(owner, reader.membershipId, "active");
    expect((await reader.client.get(path)).status).toBe(200);
  });

  it("removes every role when a membership ends, and rejoining starts with none", async () => {
    const reader = await join("auditor");
    await setStatus(owner, reader.membershipId, "ended");
    expect((await setStatus(owner, reader.membershipId, "active")).status).toBe(404);
    const application = await applicationOf(await apply(reader));
    await decide(owner, application?.approvalRequestId, { decision: "approve" });
    expect((await reader.client.get(`/organizations/${org}/permissions/me`)).data).toEqual([]);
  });

  it("protects owners from administrators, and keeps one active owner", async () => {
    const [admin, second] = [await join("administrator"), await join("owner")];
    const ownerId = await memberId(owner.email);
    expect((await setStatus(admin, ownerId, "suspended")).code).toBe("CANNOT_GIVE");
    expect((await setStatus(owner, ownerId, "ended")).code).toBe("OWN_RECORD");
    await Promise.all([setStatus(owner, second.membershipId, "suspended"), setStatus(second, ownerId, "suspended")]);
    const active = await all(
      "SELECT 1 FROM memberships m JOIN membership_roles r ON r.org_id = m.org_id AND r.membership_id = m.id WHERE m.org_id = ? AND r.role_id = 'owner' AND m.status = 'active'", org,
    );
    expect(active).toHaveLength(1);
  });
});

it("gives an outsider nothing from any organization endpoint", async () => {
  const outsider = await withMfa();
  await create(outsider, "Outsider's own");
  const spec = createApp().getOpenAPI31Document({ openapi: "3.1.0", info: { title: "t", version: "1" } });
  const calls = Object.entries(spec.paths ?? {}).flatMap(([path, methods]) =>
    path.includes("{orgId}") ? Object.keys(methods).map((method) => [method.toUpperCase(), path] as const) : [],
  );
  expect(calls.length).toBeGreaterThan(20);
  for (const [method, path] of calls) {
    const target = path.replace("/api/v1", "").replace("{orgId}", org).replaceAll(/\{\w+\}/g, "x");
    const reply = await outsider.client.call(method, target, method === "GET" || method === "DELETE" ? undefined : {});
    expect([method, path, reply.status, reply.data]).toEqual([method, path, 404, {}]);
  }
});
