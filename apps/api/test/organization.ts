import { withMfa } from "./client";

export type Person = Awaited<ReturnType<typeof withMfa>>;
export type Row = Record<string, unknown>;

export async function openOrganization(owner: Person, name = "Test") {
  const slug = `org-${crypto.randomUUID().slice(0, 8)}`;
  const org = String((await owner.client.post("/organizations", { name, slug })).data.id);
  const root = `/organizations/${org}`;
  const list = async (person: Person, path: string) => (await person.client.get(root + path)).data as unknown as Row[];
  const decide = (person: Person, requestId: unknown, body: object = { decision: "approve" }) =>
    person.client.post(`${root}/approvals/${String(requestId)}/decide`, body);
  async function join(role?: string) {
    const person = await withMfa();
    const { data } = await person.client.post("/membership-applications", { slug, message: "Please add me" });
    const application = (await list(owner, "/membership-applications")).find((a) => a.id === data.id);
    await decide(owner, application?.approvalRequestId);
    const membershipId = String((await list(owner, "/memberships")).find((m) => m.email === person.email)?.id);
    if (role) await owner.client.post(`${root}/permissions/members/${membershipId}/roles`, { roleId: role });
    return { ...person, membershipId };
  }
  return { org, slug, root, list, decide, join };
}
