import { expect } from "vitest";
import { withMfa } from "./client";
import { openOrganization, type Person, type Row } from "./organization";

/** A date some days from now in Dhaka, where test organizations are. */
export const day = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(Date.now() + offset * 86_400_000));
export const taka = (amount: number) => String(amount * 100);
let reference = 0;

/** An organization with accounting set up, two owners (one asks, one approves) and a fund. */
export async function openFund(ownershipMode: "dynamic" | "fixed" = "dynamic") {
  const approver = await withMfa();
  const o = await openOrganization(approver);
  const asker = await o.join("owner");
  await approver.client.post(`${o.root}/accounting/setup`, { startDate: "2020-01-01", endDate: "2039-12-31" });
  const send = (by: Person, path: string, body: object) => by.client.post(o.root + path, body);
  const fund = String((await send(asker, "/funds", { name: "Growth", ownershipMode })).data.id);
  /** Asks and approves. Returns the approval's answer, or the refusal of the request. */
  async function act(path: string, body: object) {
    const asked = await send(asker, path, body);
    if (asked.status !== 200) return asked;
    return o.decide(approver, asked.data.id);
  }
  const must = async (path: string, body: object) => expect((await act(path, body)).data.status, path).toBe("approved");
  async function holder(legalName: string, membershipId: string | null = null) {
    const id = String((await send(asker, "/shareholders", { kind: "person", legalName, membershipId })).data.id);
    await o.decide(approver, (await approver.client.get(`${o.root}/shareholders/${id}`)).data.approvalRequestId);
    return id;
  }
  const money = (shareholderId: string, amount: string, more: object = {}) => ({ poolId: fund, shareholderId, amount, receivedOn: day(), method: "bank_transfer", reference: `REF-${++reference}`, ...more });
  const invest = async (name: string, amount: string, date = day()) => {
    const id = String((await send(asker, "/investments", { name, category: "Real estate", poolId: fund, startDate: date })).data.id);
    await must("/investments/fund", { investmentId: id, amount, date, description: "Bought" });
    return id;
  };
  const details = async (by: Person = approver) => (await by.client.get(`${o.root}/funds/${fund}`)).data as unknown as Record<string, string> & { holders: Row[]; investments: Row[]; blocked: string | null };
  const payouts = () => o.list(approver, "/payouts");
  const entries = () => o.list(approver, "/accounting/entries");
  return { o, approver, asker, send, fund, act, must, holder, money, invest, details, payouts, entries };
}
