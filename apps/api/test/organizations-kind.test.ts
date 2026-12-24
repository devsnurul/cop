import { DEFAULT_FEATURES } from "@cop/contracts";
import { beforeAll, expect, it } from "vitest";
import { all, withMfa } from "./client";
import { openOrganization, type Person } from "./organization";

let owner: Person;
beforeAll(async () => {
  owner = await withMfa();
});
const create = async (input: object = {}) => {
  const reply = await owner.client.post("/organizations", { name: "Test club", slug: `org-${crypto.randomUUID().slice(0, 8)}`, ...input });
  return { status: reply.status, path: `/organizations/${String(reply.data.id)}`, id: reply.data.id };
};

it("gives each type its first set of tools", async () => {
  for (const kind of ["sports_club", "other"] as const) {
    const { path } = await create({ kind });
    expect((await owner.client.get(path)).data).toMatchObject({ kind, features: DEFAULT_FEATURES[kind] });
  }
  expect((await create({ kind: "shop" })).status).toBe(400);
});

it("keeps an organization without a type an investment group, and lists the type", async () => {
  const [group, club] = [await create(), await create({ kind: "club" })];
  expect((await owner.client.get(group.path)).data).toMatchObject({ kind: "investment", features: ["investing"] });
  expect((await owner.client.get("/organizations")).data).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: group.id, kind: "investment" }), expect.objectContaining({ id: club.id, kind: "club" }),
  ]));
});

it("changes type and tools apart from each other, and records it", async () => {
  const { path, id } = await create({ kind: "sports_club" });
  const put = (body: object) => owner.client.call("PUT", path, { name: "Test club", timezone: "Asia/Dhaka", ...body });
  expect((await put({ kind: "investment", features: DEFAULT_FEATURES.sports_club })).status).toBe(200);
  expect((await owner.client.get(path)).data).toMatchObject({ kind: "investment", features: DEFAULT_FEATURES.sports_club });
  expect((await put({ kind: "investment", features: [] })).status).toBe(200);
  expect((await owner.client.get(path)).data).toMatchObject({ features: [] });
  expect((await put({ kind: "investment", features: ["people", "people"] })).status).toBe(400);
  const [first] = await all("SELECT metadata_json FROM audit_events WHERE org_id = ? AND action = 'organization.updated' ORDER BY created_at, rowid", id);
  expect(JSON.parse(String(first?.metadata_json))).toMatchObject({ before: { kind: "sports_club" }, after: { kind: "investment" } });
});

it("lets only people with the permission change it", async () => {
  const o = await openOrganization(owner);
  const coach = await o.join("coach");
  expect((await coach.client.call("PUT", o.root, { name: "Mine", timezone: "Asia/Dhaka", kind: "club", features: [] })).code).toBe("NOT_ALLOWED");
});
