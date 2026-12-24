import type { clubMoneyInputSchema, clubMoneyReverseSchema, duePaymentSchema } from "@cop/contracts";
import type { z } from "zod";
import type { AuditContext } from "../../platform/audit";
import { AppError, REFERENCE_USED } from "../../platform/errors";
import { guard } from "../../platform/guard";
import { listAccounts, mustBeOpen } from "../accounting/service";
import type { Access } from "../authorization/access";
import { mustNotWait, notFuture, send } from "../capital/requests";
import type { findPerson } from "../people/service";
import { findDues, mustStand, type findMoney } from "./operations";

type Found<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;
export type Due = Found<typeof findDues>[number];

/** Early answers for the person asking. Triggers check the date and the reference again at approval. */
async function mustBeUsable(db: D1Database, access: Access, date: string, payment?: { method: string; reference: string }) {
  notFuture(access, date);
  await mustBeOpen(db, access.orgId, date);
  if (!payment) return;
  const used = await db
    .prepare(
      `SELECT 1 FROM club_money m WHERE m.org_id = ? AND m.method = ? AND lower(m.reference) = lower(?)
         AND NOT EXISTS (SELECT 1 FROM club_money_reversals r WHERE r.org_id = m.org_id AND r.money_id = m.id)`,
    )
    .bind(access.orgId, payment.method, payment.reference)
    .first();
  if (used) throw new AppError(409, "ALREADY_RECORDED", REFERENCE_USED);
  await mustNotWait(db, access.orgId, ["due_payment", "club_money"], payment);
}
/** The request names the person's account as its subject, so that account must still be the same when it is saved. */
const sameAccount = (db: D1Database, orgId: string, personId: string, membershipId: string | null) =>
  guard(db, "(SELECT membership_id FROM people WHERE org_id = ? AND id = ?) IS ?", orgId, personId, membershipId);

export async function askDuePayment(db: D1Database, ctx: AuditContext, access: Access, who: Found<typeof findPerson>, input: z.output<typeof duePaymentSchema>) {
  await mustBeUsable(db, access, input.receivedOn, input);
  const dues = new Map((await findDues(db, access.orgId, input.lines.map((l) => l.dueId))).filter((d) => d.person_id === who.id).map((d) => [d.id, d]));
  const lines = input.lines.map((line) => {
    const due = dues.get(line.dueId);
    if (!due) throw new AppError(422, "UNKNOWN_FEE", "Choose fees of this person.");
    if (BigInt(line.amount) > BigInt(due.outstanding)) throw new AppError(422, "TOO_MUCH", `This is more than what is still owed on "${due.fee}".`);
    return { ...line, fee: due.fee, periodStart: due.period_start };
  });
  const amount = lines.reduce((sum, l) => sum + BigInt(l.amount), 0n);
  const { statements, result } = await send(db, ctx, access, "due_payment", { ...input, lines, person: who.name }, amount, [who.user_id]);
  return { statements: [sameAccount(db, access.orgId, who.id, who.membership_id), ...statements], result };
}

export async function askWaiver(db: D1Database, ctx: AuditContext, access: Access, due: Due, reason: string) {
  if (due.waived) throw new AppError(409, "ALREADY_WAIVED", "This fee was already waived once. What is owed now can only be paid.");
  if (due.outstanding === "0") throw new AppError(409, "ALREADY_PAID", "This was already paid.");
  const payload = { dueId: due.id, personId: due.person_id, person: due.person, fee: due.fee, periodStart: due.period_start, outstanding: due.outstanding, reason };
  const { statements, result } = await send(db, ctx, access, "due_waiver", payload, BigInt(due.outstanding), [due.user_id]);
  return { statements: [sameAccount(db, access.orgId, due.person_id, due.membership_id), ...statements], result };
}

export async function askMoney(db: D1Database, ctx: AuditContext, access: Access, input: z.output<typeof clubMoneyInputSchema>) {
  await mustBeUsable(db, access, input.date, input);
  const account = (await listAccounts(db, access.orgId)).find((a) => a.id === input.accountId);
  if (!account) throw new AppError(422, "UNKNOWN_ACCOUNT", "This account does not exist.");
  if (account.control) throw new AppError(422, "CONTROL_ACCOUNT", `"${account.name}" follows other records. Choose another account.`);
  if (account.type !== (input.kind === "income" ? "income" : "expense")) {
    throw new AppError(422, "WRONG_ACCOUNT", input.kind === "income" ? "Choose an income account." : "Choose an expense account.");
  }
  const event = input.eventId ? await db.prepare("SELECT title FROM events WHERE org_id = ? AND id = ?").bind(access.orgId, input.eventId).first<{ title: string }>() : null;
  if (input.eventId && !event) throw new AppError(422, "UNKNOWN_EVENT", "This event does not exist.");
  return send(db, ctx, access, "club_money", { ...input, account: account.name, event: event?.title ?? null }, BigInt(input.amount));
}

export async function askMoneyReversal(db: D1Database, ctx: AuditContext, access: Access, money: Found<typeof findMoney>, input: z.output<typeof clubMoneyReverseSchema>) {
  mustStand(money);
  await mustBeUsable(db, access, input.date);
  if (input.date < money.date) throw new AppError(422, "TOO_EARLY", "The reversal can't be dated before the payment.");
  const { id: moneyId, kind, account, person_id: personId, person, amount, date: originalDate, reference, description } = money;
  const { statements, result } = await send(db, ctx, access, "club_money_reversal", { moneyId, kind, account, personId, person, amount, originalDate, reference, description, ...input }, BigInt(amount), [money.user_id]);
  return { statements: [...(personId ? [sameAccount(db, access.orgId, personId, money.membership_id)] : []), ...statements], result };
}
