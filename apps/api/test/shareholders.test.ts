import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { notifyApprovers, remindOverdue } from "../src/modules/approvals/notify";
import { all, withMfa } from "./client";
import { openOrganization, type Person } from "./organization";

type Member = Person & { membershipId: string };
let owner: Person;
let admin: Member;
let member: Member;
let o: Awaited<ReturnType<typeof openOrganization>>;

const PDF = "%PDF-1.7 test";
const form = (fields: Record<string, string>, content = PDF, name = "রহিম (signed).pdf") => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  data.set("file", new File([content], name, { type: "application/pdf" }));
  return data;
};
const register = (by: Person, input: object = {}) =>
  by.client.post(`${o.root}/shareholders`, { kind: "person", legalName: "Rahim Uddin", identityNumber: "NID-123", ...input });
const details = async (by: Person, id: string) => (await by.client.get(`${o.root}/shareholders/${id}`)).data;
const upload = (by: Person, fields: Record<string, string>, content?: string) => by.client.post(`${o.root}/documents`, form(fields, content));
const review = (by: Person, id: unknown, version = 1, body: object = { result: "verified" }) =>
  by.client.post(`${o.root}/documents/${String(id)}/versions/${version}/review`, body);
const link = (by: Person, id: unknown, version = 1) => by.client.post(`${o.root}/documents/${String(id)}/versions/${version}/download-link`);
const open = (by: Person, url: unknown) => by.client.get(String(url).replace("/api/v1", ""));

beforeEach(async () => {
  owner = await withMfa();
  o = await openOrganization(owner);
  [admin, member] = await Promise.all([o.join("administrator"), o.join("shareholder")]);
});

describe("shareholder registration", () => {
  it("needs someone else, and nobody approves their own record", async () => {
    const { data } = await register(admin, { membershipId: member.membershipId });
    const id = String(data.id);
    expect((await register(admin, { membershipId: member.membershipId })).code).toBe("ALREADY_SHAREHOLDER");
    const { approvalRequestId, status } = await details(admin, id);
    expect(status).toBe("pending");
    expect((await o.decide(admin, approvalRequestId)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    await owner.client.post(`${o.root}/permissions/members/${member.membershipId}/roles`, { roleId: "compliance_officer" });
    expect((await o.decide(member, approvalRequestId)).code).toBe("OWN_RECORD");
    expect((await o.decide(owner, approvalRequestId)).data.status).toBe("approved");
    expect((await details(admin, id)).status).toBe("active");
    await expect(all("UPDATE shareholders SET legal_name = 'Other' WHERE id = ?", id)).rejects.toThrow("record is fixed");
  });

  it("cannot become active without the approval, and can be tried again after it is withdrawn", async () => {
    const input = { membershipId: member.membershipId };
    const id = String((await register(admin, input)).data.id);
    await expect(all("UPDATE shareholders SET status = 'active' WHERE id = ?", id)).rejects.toThrow("not approved");
    await admin.client.post(`${o.root}/approvals/${String((await details(admin, id)).approvalRequestId)}/cancel`);
    expect((await details(admin, id)).status).toBe("rejected");
    expect((await register(admin, input)).status).toBe(200);
  });

  it("hides the identity number, and shows a shareholder only their own record", async () => {
    const own = String((await register(owner, { membershipId: member.membershipId })).data.id);
    const other = String((await register(owner, { legalName: "Karim" })).data.id);
    expect(await details(admin, own)).toMatchObject({ identityNumber: null, identityNumberHidden: true });
    expect(await details(member, own)).toMatchObject({ identityNumber: "NID-123" });
    expect(await details(owner, own)).toMatchObject({ identityNumber: "NID-123" });
    expect(await all("SELECT actor_id FROM audit_events WHERE action = 'identity_number.viewed' AND resource_id = ?", own)).toHaveLength(1);
    expect((await o.list(member, "/shareholders")).map((s) => s.id)).toEqual([own]);
    expect((await member.client.get(`${o.root}/shareholders/${other}`)).code).toBe("NOT_ALLOWED");
    const approvals = JSON.stringify(await o.list(admin, "/approvals"));
    expect(approvals).toContain("Karim");
    expect(approvals).not.toContain("NID-123");
  });

  it("keeps nominee shares within 100%", async () => {
    const path = `${o.root}/shareholders/${String((await register(owner)).data.id)}/representatives`;
    const nominee = (shareBp: number | null) => admin.client.post(path, { kind: "nominee", name: "Nominee", relation: "Sister", shareBp });
    const first = await nominee(6000);
    expect((await nominee(4001)).code).toBe("OVER_100_PERCENT");
    expect((await nominee(4000)).status).toBe(200);
    expect((await nominee(null)).code).toBe("INVALID_INPUT");
    expect((await admin.client.call("DELETE", `${path}/${String(first.data.id)}`)).status).toBe(200);
    expect((await nominee(6000)).status).toBe(200);
  });
});

describe("documents", () => {
  let shareholderId: string;
  beforeEach(async () => {
    shareholderId = String((await register(owner, { membershipId: member.membershipId })).data.id);
  });

  it("verifies identity only through someone who did not upload it, and again after a new version", async () => {
    const { data } = await upload(member, { kind: "identity", title: "National ID", shareholderId });
    const officer = await o.join("compliance_officer");
    expect((await review(admin, data.id)).code).toBe("NOT_ALLOWED");
    expect((await review(officer, data.id)).status).toBe(200);
    expect((await review(officer, data.id)).code).toBe("ALREADY_REVIEWED");
    expect((await details(owner, shareholderId)).identityVerified).toBe(true);
    await officer.client.post(`${o.root}/documents/${String(data.id)}/versions`, form({}));
    expect((await details(owner, shareholderId)).identityVerified).toBe(false);
    expect((await review(officer, data.id, 2)).code).toBe("OWN_REQUEST");
    await expect(all("UPDATE document_versions SET size = 1 WHERE document_id = ?", data.id)).rejects.toThrow("append-only");
  });

  it("gives a download link to the right person only, and only while it is valid", async () => {
    const { data } = await upload(member, { kind: "identity", title: "National ID", shareholderId });
    expect((await link(admin, data.id)).code).toBe("NOT_ALLOWED");
    expect(await o.list(admin, "/documents")).toEqual([]);
    const { url } = (await link(member, data.id)).data;
    const file = await open(member, url);
    expect(file.text).toBe(PDF);
    expect(file.headers.get("content-disposition")).toMatch(/^attachment; filename\*=UTF-8''%E0.*%28signed%29\.pdf$/);
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await open(owner, url)).code).toBe("LINK_EXPIRED");
    expect((await open(member, String(url).replace("/versions/1/", "/versions/2/"))).code).toBe("LINK_EXPIRED");
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
    expect((await open(member, url)).code).toBe("LINK_EXPIRED");
    vi.restoreAllMocks();
    expect(await all("SELECT 1 FROM audit_events WHERE action = 'document.download_link' AND resource_id = ?", data.id)).toHaveLength(1);
  });

  it("refuses wrong files, wrong owners and other people's records", async () => {
    const fields = { kind: "other", title: "File", shareholderId };
    expect((await upload(member, fields, "<html><script>alert(1)</script>")).code).toBe("FILE_TYPE");
    expect((await upload(member, fields, "")).code).toBe("FILE_SIZE");
    expect((await upload(member, fields, PDF + "x".repeat(10 * 1024 * 1024))).code).toBe("FILE_SIZE");
    expect((await upload(owner, { kind: "organization", title: "Rules", shareholderId })).code).toBe("WRONG_OWNER");
    expect((await upload(member, { kind: "organization", title: "Rules" })).code).toBe("NOT_ALLOWED");
    const other = String((await register(owner, { legalName: "Karim" })).data.id);
    expect((await upload(member, { ...fields, shareholderId: other })).code).toBe("NOT_ALLOWED");
    expect((await env.DOCUMENTS.list()).objects).toHaveLength((await all("SELECT 1 FROM document_versions")).length);
  });

  it("ties an agreement to the exact file that was signed", async () => {
    const path = `${o.root}/shareholders/${shareholderId}/agreements`;
    const agreement = { title: "Shareholder agreement", signedOn: "2026-12-01", effectiveFrom: "2027-01-01" };
    const wrong = (await upload(admin, { kind: "other", title: "Photo", shareholderId })).data.id;
    expect((await admin.client.post(path, { ...agreement, documentId: wrong })).code).toBe("NO_AGREEMENT_FILE");
    const { data } = await upload(admin, { kind: "agreement", title: "Signed", shareholderId });
    expect((await admin.client.post(path, { ...agreement, documentId: data.id })).status).toBe(200);
    await admin.client.post(`${o.root}/documents/${String(data.id)}/versions`, form({}));
    expect((await review(owner, data.id)).status).toBe(200);
    expect((await details(owner, shareholderId)).agreements).toMatchObject([{ documentVersion: 1, verified: true }]);
  });
});

it("emails only people who can decide, and reminds them once when a step is late", async () => {
  await owner.client.post(`${o.root}/approvals/policies`, {
    operation: "shareholder_registration", tiers: [{ upTo: null, steps: [{ roleId: null, requiredCount: 1, deadlineHours: 24 }] }],
  });
  const officer = await o.join("compliance_officer");
  const second = await o.join("owner");
  const [policy] = await o.list(second, "/approvals");
  await o.decide(second, policy?.id);
  const { data } = await register(admin);
  const requestId = String((await details(admin, String(data.id))).approvalRequestId);
  const sent = async () =>
    (await all("SELECT json_extract(payload_json, '$.to') AS t, json_extract(payload_json, '$.subject') AS s FROM outbox WHERE topic = 'email.send' AND payload_json LIKE '%needs your decision%'"));
  await notifyApprovers(env, { orgId: o.org, requestId, overdue: false }, "message-1");
  expect((await sent()).map((m) => m.t).sort()).toEqual([owner.email, officer.email, second.email].sort());

  const reminders = () => all("SELECT 1 FROM outbox WHERE topic = 'approval.notify' AND json_extract(payload_json, '$.requestId') = ? AND json_extract(payload_json, '$.overdue') = 1", requestId);
  await remindOverdue(env.DB);
  expect(await reminders()).toHaveLength(0);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 25 * 3_600_000);
  await remindOverdue(env.DB);
  await remindOverdue(env.DB);
  vi.restoreAllMocks();
  expect(await reminders()).toHaveLength(1);
  expect((await details(admin, String(data.id))).status).toBe("pending");
});
