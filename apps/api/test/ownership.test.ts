import { beforeEach, expect, it } from "vitest";
import { all, withMfa } from "./client";
import { openOrganization, type Person, type Row } from "./organization";

let owner: Person;
let second: Person & { membershipId: string };
let o: Awaited<ReturnType<typeof openOrganization>>;
let classId: string;

async function shareholder(legalName: string, membershipId: string | null = null, approve = true) {
  const id = String((await second.client.post(`${o.root}/shareholders`, { kind: "person", legalName, membershipId })).data.id);
  const record = (await owner.client.get(`${o.root}/shareholders/${id}`)).data;
  if (approve) expect((await o.decide(owner, record.approvalRequestId)).data.status).toBe("approved");
  return id;
}
const ask = (by: Person, body: object) => by.client.post(`${o.root}/ownership/changes`, { shareClassId: classId, reason: "Agreed", effectiveDate: "2026-08-01", ...body });
async function change(body: object) {
  const { data, code } = await ask(second, body);
  return code ? { code, data } : o.decide(owner, data.id);
}
const holdings = async (by: Person, date = "2026-12-01") =>
  (await by.client.get(`${o.root}/ownership/classes/${classId}/holdings?date=${date}`)).data as unknown as { totalShares: string; holders: Row[] };

beforeEach(async () => {
  owner = await withMfa();
  o = await openOrganization(owner);
  second = await o.join("owner");
  classId = String((await owner.client.post(`${o.root}/ownership/classes`, { name: "Ordinary", authorizedShares: "1000" })).data.id);
});

it("keeps the whole history, and answers for any date", async () => {
  const [rahim, karim] = [await shareholder("Rahim"), await shareholder("Karim")];
  expect((await change({ kind: "issue", shareholderId: rahim, shares: "600" })).data.status).toBe("approved");
  await change({ kind: "transfer", shareholderId: rahim, toShareholderId: karim, shares: "150", effectiveDate: "2026-09-01" });
  await change({ kind: "cancel", shareholderId: karim, shares: "50", effectiveDate: "2026-10-01" });
  expect(await holdings(owner, "2026-08-31")).toMatchObject({ totalShares: "600", holders: [{ legalName: "Rahim", shares: "600" }] });
  expect(await holdings(owner)).toMatchObject({ totalShares: "550", holders: [{ legalName: "Rahim", shares: "450" }, { legalName: "Karim", shares: "100" }] });
  expect(await o.list(owner, `/ownership/classes/${classId}/history`)).toHaveLength(4);
  await expect(all("UPDATE share_transactions SET delta_shares = 1")).rejects.toThrow("append-only");
  await expect(all("DELETE FROM share_transactions")).rejects.toThrow("append-only");
});

it("refuses too many, too few, out of order, future or unapproved", async () => {
  const [rahim, karim, pending] = [await shareholder("Rahim"), await shareholder("Karim"), await shareholder("Waiting", null, false)];
  await change({ kind: "issue", shareholderId: rahim, shares: "900" });
  expect((await change({ kind: "issue", shareholderId: karim, shares: "101" })).code).toBe("RULE_BROKEN");
  expect((await change({ kind: "cancel", shareholderId: rahim, shares: "901" })).code).toBe("RULE_BROKEN");
  expect((await change({ kind: "cancel", shareholderId: rahim, shares: "1", effectiveDate: "2026-07-31" })).code).toBe("RULE_BROKEN");
  expect((await change({ kind: "issue", shareholderId: karim, shares: "1", effectiveDate: "2999-01-01" })).code).toBe("FUTURE_DATE");
  expect((await change({ kind: "issue", shareholderId: pending, shares: "1" })).code).toBe("NOT_ACTIVE");
  expect((await change({ kind: "issue", shareholderId: rahim, toShareholderId: karim, shares: "1" })).code).toBe("INVALID_INPUT");
  expect((await holdings(owner)).totalShares).toBe("900");
});

it("never sells the same shares twice at the same moment", async () => {
  const [rahim, karim] = [await shareholder("Rahim"), await shareholder("Karim")];
  await change({ kind: "issue", shareholderId: rahim, shares: "100" });
  const transfer = { kind: "transfer", shareholderId: rahim, toShareholderId: karim, shares: "100", effectiveDate: "2026-09-01" };
  const asked = [await ask(second, transfer), await ask(second, transfer)];
  const results = await Promise.all(asked.map((a) => o.decide(owner, a.data.id)));
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await holdings(owner)).toMatchObject({ totalShares: "100", holders: [{ legalName: "Karim", shares: "100" }] });
});

it("lets nobody approve a change to their own shares, and shows people only their own", async () => {
  const third = await o.join("shareholder");
  const mine = await shareholder("Second", second.membershipId);
  const theirs = await shareholder("Third", third.membershipId);
  const { data } = await ask(owner, { kind: "issue", shareholderId: mine, shares: "10" });
  expect((await o.decide(second, data.id)).code).toBe("OWN_RECORD");
  expect((await o.decide(owner, data.id)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
  await change({ kind: "issue", shareholderId: theirs, shares: "30" });
  const other = await shareholder("Other");
  await change({ kind: "issue", shareholderId: other, shares: "70" });
  expect(await holdings(third)).toMatchObject({ totalShares: "100", holders: [{ legalName: "Third", shares: "30" }] });
  expect(await o.list(third, `/ownership/classes/${classId}/history`)).toHaveLength(1);
  expect((await ask(third, { kind: "issue", shareholderId: theirs, shares: "1" })).code).toBe("NOT_ALLOWED");
});
