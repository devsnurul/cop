import { env } from "cloudflare:workers";
import { withMfa } from "./client";
import { openOrganization } from "./organization";

/** Puts someone straight into the member register. */
export async function addPerson(orgId: string, name: string, more: { membershipId?: string; status?: string } = {}) {
  const id = crypto.randomUUID();
  await env.DB
    .prepare("INSERT INTO people (org_id, id, member_no, name, status, joined_on, phone, born_on, contact, membership_id, created_at) VALUES (?, ?, ?, ?, ?, '2026-01-01', '01700000000', '2015-05-05', 'Secret parent', ?, 1)")
    .bind(orgId, id, id.slice(0, 8), name, more.status ?? "active", more.membershipId ?? null)
    .run();
  return id;
}
/** A club, and another club with the same owner, whose records must never mix. */
export async function openClubs() {
  const owner = await withMfa();
  const [o, other] = [await openOrganization(owner, "Club"), await openOrganization(owner, "Other club")];
  return { owner, o, other };
}
export const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
