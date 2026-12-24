import { z } from "zod";
import { dateSchema, reasonSchema } from "./accounting";
import { PAYMENT_METHODS } from "./capital";
import { amountSchema } from "./money";

const id = z.string().min(1).max(64);
const name = z.string().trim().min(2, "Enter at least 2 characters.").max(120);
const short = z.string().trim().max(60);
const note = z.string().trim().max(2000);
const money = z.string();
const payment = { method: z.enum(PAYMENT_METHODS), reference: z.string().trim().min(2, "Enter the bank or receipt reference.").max(100) };

/** Each club may have this many people in its register, to protect the shared database. */
export const MAX_PEOPLE = 1000;
/** One crore taka in poisha. */
export const MAX_FEE = 1_000_000_000;
const feeAmount = amountSchema.refine((v) => BigInt(v) <= BigInt(MAX_FEE), "A fee can be at most one crore taka (1,00,00,000).");

// ---- People: the register of members. Most have no account on the site, such as children in a sports club.
export const PERSON_STATUSES = ["active", "paused", "left"] as const;
export const personInputSchema = z.object({
  name,
  /** Empty means the next free number. */
  memberNo: z.string().trim().max(20).default(""),
  /** Such as Senior, Junior, Life member. Fees can be charged by category. */
  category: short.default(""),
  joinedOn: dateSchema,
  phone: z.string().trim().max(30).default(""),
  email: z.union([z.literal(""), z.email("Enter a valid email.").max(200)]).default(""),
  bornOn: dateSchema.nullable().default(null),
  /** For a child, or someone to call in an emergency. */
  contact: z.string().trim().max(200).default(""),
  /** They asked for no email or SMS. Someone without an account can't choose that alone, so the club keeps it here. */
  noMessages: z.boolean().default(false),
  /** The account of the same person, if they have one. They then see their own fees, events and teams. */
  membershipId: id.nullable().default(null),
});
/** Without `noMessages`, what is saved stays, so an older page never turns messages back on. */
export const personUpdateSchema = personInputSchema.extend({ noMessages: z.boolean().optional(), status: z.enum(PERSON_STATUSES), memberNo: z.string().trim().min(1, "Enter a member number.").max(20) });
export const personImportSchema = z.object({ people: z.array(personInputSchema.omit({ membershipId: true, noMessages: true })).min(1).max(300) });
/** `private` is null for people who may only see the list. */
export const personSchema = z.object({
  id: z.string(), name: z.string(), memberNo: z.string(), category: z.string(), status: z.enum(PERSON_STATUSES), joinedOn: z.string(), leftOn: z.string().nullable(),
  private: z.object({ phone: z.string(), email: z.string(), bornOn: z.string().nullable(), contact: z.string(), noMessages: z.boolean(), membershipId: z.string().nullable() }).nullable(),
});
export type Person = z.infer<typeof personSchema>;

// ---- Fees. Books are on a cash basis: a fee reaches the ledger when it is paid, not when it is charged.
export const FEE_PERIODS = ["once", "monthly", "quarterly", "yearly"] as const;
export const feePlanInputSchema = z.object({ name, amount: feeAmount, period: z.enum(FEE_PERIODS), active: z.boolean().default(true) });
export const feePlanSchema = z.object({ id: z.string(), name: z.string(), amount: money, period: z.enum(FEE_PERIODS), active: z.boolean() });
export type FeePlan = z.infer<typeof feePlanSchema>;
export const chargeSchema = z.object({
  planId: id,
  /** The first day of the month, quarter or year it is for. For a one-time fee, the day it is charged. One person is charged once per plan and period. */
  periodStart: dateSchema,
  dueOn: dateSchema,
  who: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("everyone") }), z.object({ kind: z.literal("category"), category: z.string().trim().min(1).max(60) }),
    z.object({ kind: z.literal("people"), personIds: z.array(id).min(1).max(MAX_PEOPLE) }),
  ]),
});
export const chargedSchema = z.object({ created: z.number(), skipped: z.number() });
export const dueSchema = z.object({
  id: z.string(), planName: z.string(), personId: z.string(), personName: z.string(), memberNo: z.string(), periodStart: z.string(), dueOn: z.string(),
  amount: money, paid: money, outstanding: money, status: z.enum(["paid", "open", "overdue", "waived"]),
  /** Forgiven by an approved waiver. `amount` = `paid` + `waived` + `outstanding`. The status is `waived` only when nothing is owed any more. */
  waived: money,
  /** In payments and waivers that nobody approved yet. It is still part of `outstanding`, and can be more than that when something was entered twice. */
  waiting: money,
});
export type Due = z.infer<typeof dueSchema>;
export const dueQuerySchema = z.object({ personId: id.optional(), status: z.enum(["unpaid", "all"]).default("unpaid"), cursor: z.string().max(200).optional() });
/** One payment can cover several fees of one person. The ledger entry is made when someone else approves. */
export const duePaymentSchema = z
  .object({ personId: id, receivedOn: dateSchema, ...payment, lines: z.array(z.object({ dueId: id, amount: feeAmount })).min(1).max(50) })
  .refine((v) => new Set(v.lines.map((l) => l.dueId)).size === v.lines.length, { path: ["lines"], message: "List each fee once." });
export const dueWaiveSchema = reasonSchema;

// ---- Other money of the club: donations, sponsors, tickets, rent, equipment, travel.
export const clubMoneyInputSchema = z.object({
  kind: z.enum(["income", "spending"]),
  /** An income or expense account that no other record controls. */
  accountId: id, amount: amountSchema, date: dateSchema, ...payment,
  description: z.string().trim().min(3, "Describe what it was for.").max(200), eventId: id.nullable().default(null),
});
export const clubMoneySchema = z.object({
  id: z.string(), kind: z.enum(["fees", "income", "spending"]), accountName: z.string(), personName: z.string().nullable(), eventId: z.string().nullable(), eventTitle: z.string().nullable(),
  amount: money, date: z.string(), method: z.string(), reference: z.string(), description: z.string(), reversed: z.boolean(),
});
export type ClubMoney = z.infer<typeof clubMoneySchema>;
export const clubMoneyReverseSchema = reasonSchema.extend({ date: dateSchema });
/** This calendar year where the organization is. `unpaid` and `overdue` are for all time. */
export const clubSummarySchema = z.object({
  activePeople: z.number(), fees: money, income: money, spending: money, unpaid: money, overdue: money, peopleOverdue: z.number(),
  months: z.array(z.object({ month: z.string(), in: money, out: money })),
});

// ---- Events, attendance and matches
export const EVENT_KINDS = ["practice", "match", "meeting", "social", "other"] as const;
const at = z.iso.datetime().refine((v) => v >= "2000" && v < "2101", "Choose a year from 2000 to 2100.");
export const matchInputSchema = z.object({ opponent: name, place: z.enum(["home", "away", "neutral"]).default("home"), competition: z.string().trim().max(120).default("") });
export const eventInputSchema = z
  .object({
    title: name, kind: z.enum(EVENT_KINDS), startsAt: at, endsAt: at, location: z.string().trim().max(200).default(""), description: note.default(""),
    teamId: id.nullable().default(null), match: matchInputSchema.nullable().default(null),
  })
  .refine((e) => Date.parse(e.endsAt) > Date.parse(e.startsAt), { path: ["endsAt"], message: "The end must be after the start." })
  .refine((e) => (e.kind === "match") === (e.match !== null), { path: ["match"], message: "Enter the opponent of the match." })
  .refine((e) => e.kind !== "match" || e.teamId !== null, { path: ["teamId"], message: "Choose the team that plays." });
/** With `weeks`, the same event is planned that many times, a week apart. Each one is then an event of its own. */
export const newEventSchema = eventInputSchema
  .safeExtend({ weeks: z.number().int().min(1).max(52, "Choose up to 52 weeks.").default(1) })
  .refine((e) => e.kind !== "match" || e.weeks === 1, { path: ["weeks"], message: "A match can't repeat." });
export const matchResultSchema = z.object({ ourScore: z.number().int().min(0).max(9999), theirScore: z.number().int().min(0).max(9999), note: note.default("") });
export const REPLIES = ["yes", "no", "maybe"] as const;
export const replySchema = z.object({ reply: z.enum(REPLIES) });
export const attendanceSchema = z.object({ lines: z.array(z.object({ personId: id, attended: z.boolean().nullable() })).min(1).max(MAX_PEOPLE) });
export const eventQuerySchema = z.object({ from: at.optional(), to: at.optional(), teamId: id.optional() });
export const clubEventSchema = z.object({
  id: z.string(), title: z.string(), kind: z.enum(EVENT_KINDS), startsAt: z.string(), endsAt: z.string(), location: z.string(), description: z.string(), cancelled: z.boolean(),
  teamId: z.string().nullable(), teamName: z.string().nullable(),
  /** The reply of the person who asks. Null when they have not replied or are not in the member register. */
  myReply: z.enum(REPLIES).nullable(),
  match: z.object({ opponent: z.string(), place: z.enum(["home", "away", "neutral"]), competition: z.string(), ourScore: z.number().nullable(), theirScore: z.number().nullable(), note: z.string() }).nullable(),
});
export type ClubEvent = z.infer<typeof clubEventSchema>;
export const clubEventDetailsSchema = clubEventSchema.extend({
  /** Only here, because counting reads every reply. */
  yes: z.number(), no: z.number(), maybe: z.number(), attended: z.number(),
  /** The team's players, or every active person when the event has no team, and anyone who replied. */
  people: z.array(z.object({ personId: z.string(), name: z.string(), memberNo: z.string(), reply: z.enum(REPLIES).nullable(), attended: z.boolean().nullable() })),
});

// ---- Teams
export const teamInputSchema = z.object({ name, sport: short.default(""), season: short.default(""), active: z.boolean().default(true) });
export const playersSchema = z
  .object({ players: z.array(z.object({ personId: id, position: short.default(""), shirtNo: z.number().int().min(0).max(999).nullable().default(null), captain: z.boolean().default(false) })).max(100) })
  .refine((v) => new Set(v.players.map((p) => p.personId)).size === v.players.length, { path: ["players"], message: "List each player once." });
export const teamSchema = z.object({
  id: z.string(), name: z.string(), sport: z.string(), season: z.string(), active: z.boolean(), players: z.number(),
  played: z.number(), won: z.number(), drawn: z.number(), lost: z.number(), scored: z.number(), conceded: z.number(),
});
export type Team = z.infer<typeof teamSchema>;
export const teamDetailsSchema = teamSchema.extend({
  squad: z.array(z.object({ personId: z.string(), name: z.string(), memberNo: z.string(), position: z.string(), shirtNo: z.number().nullable(), captain: z.boolean() })),
});

// ---- Committee. A past term stays in the list.
export const committeeInputSchema = z
  .object({ title: name, personId: id, startsOn: dateSchema, endsOn: dateSchema.nullable().default(null) })
  .refine((v) => v.endsOn === null || v.endsOn >= v.startsOn, { path: ["endsOn"], message: "The end can't be before the start." });
export const committeeEndSchema = z.object({ endsOn: dateSchema });
export const committeePostSchema = z.object({ id: z.string(), title: z.string(), personId: z.string(), personName: z.string(), startsOn: z.string(), endsOn: z.string().nullable(), current: z.boolean() });

export const personDetailsSchema = personSchema.extend({
  teams: z.array(z.object({ id: z.string(), name: z.string(), position: z.string() })), posts: z.array(committeePostSchema),
  attended: z.number(), missed: z.number(),
  /** Null without permission to see this person's fees. */
  outstanding: money.nullable(),
});
