import { MAX_PEOPLE, type ApiError } from "@cop/contracts";

/** An error whose code and message are safe to show to the client. */
export class AppError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

export function errorBody(
  requestId: string,
  code: string,
  message: string,
  fields: Record<string, string[]> = {},
): ApiError {
  return { error: { code, message, fields }, meta: { requestId } };
}

const SHARED_TRANSFER = "If one transfer paid for several people, add the person's name after the reference.";
export const REFERENCE_USED = `This payment reference was already recorded. ${SHARED_TRANSFER}`;
export const REFERENCE_WAITING = `This payment reference already waits for approval. ${SHARED_TRANSFER}`;
export const registerFull = () => new AppError(409, "PLAN_LIMIT_REACHED", `The member register is full. It holds up to ${MAX_PEOPLE.toLocaleString("en-IN")} people.`);

const RULES: Record<string, string> = {
  "plan: members": "This organization's plan has no room for another active member. Ask the platform for a larger plan.",
  "plan: funds": "This organization's plan has no room for another fund. Ask the platform for a larger plan.",
  "plan: storage": "This organization's plan has no storage left for this file. Ask the platform for a larger plan.",
  "distribution: another one is pending": "Another distribution for this is already waiting for approval.",
  "distribution: holdings changed after the record date": "Holdings changed today. Try again tomorrow.",
  "record: already paid": "This was already paid.",
  "record: a commitment can only be cancelled": "This commitment was already cancelled.",
  "record: the two lines do not match": "The amounts or accounts are different.",
  "people: member number used": "Another person has this member number.",
  "people: account linked": "Another person in the register is linked to this account.",
  "record: people are kept": "People stay in the register. Mark the person as left instead.",
  "record: fees are kept": "This fee was already paid or waived, and its record can't be changed.",
  "record: club money is kept": "This was already reversed, or its record can't be changed.",
  "club: reference used": REFERENCE_USED,
  "club: other person": "One of these fees belongs to another person.",
  "club: fee overpaid": "This is more than what is still owed on one of these fees. Another payment or a waiver may have been approved first.",
  "club: more than received": "The fees add up to more than the payment.",
  "UNIQUE constraint failed: index 'contributions_reference'": "This payment reference was already recorded.",
  "UNIQUE constraint failed: reconciliations.": "One of these lines is already matched.",
  "NOT NULL constraint failed: journal_lines.account_id": "Set up accounting first.",
  "ledger: period closed or date outside period": "This date is in a closed period.",
  "ledger: periods overlap": "This period overlaps another one.",
  "ledger: only a posted entry can be reversed": "Only a posted entry can be reversed.",
  "ledger: posted entry already exists": "This was already posted.",
  "holdings: not enough shares": "The shareholder does not have that many shares.",
  "holdings: not enough units": "The shareholder does not have that many units.",
  "holdings: shareholder is not active": "This shareholder is not approved yet.",
  "holdings: a later change exists": "A later change exists for this shareholder. Use a later date.",
  "holdings: more than the authorized shares": "This is more than the authorized number of shares.",
  "holdings: date is already settled": "This date is in a closed period, or before a distribution that was approved.",
  "holdings: frozen by a pending distribution": "Holdings can't change while a distribution is waiting for approval.",
  "NOT NULL constraint failed: journal_entries.period_id": "No accounting period covers this date.",
  "UNIQUE constraint failed: journal_entries.org_id, journal_entries.reversal_of": "This entry was already reversed.",
  "UNIQUE constraint failed: accounts.org_id, accounts.code": "Another account uses this code.",
  "UNIQUE constraint failed: share_classes.org_id, share_classes.name": "Another share class uses this name.",
  "UNIQUE constraint failed: index 'people_member_no'": "Another person has this member number.",
  "UNIQUE constraint failed: people.org_id, people.membership_id": "Another person in the register is linked to this account.",
  "UNIQUE constraint failed: fee_plans.org_id, fee_plans.name": "Another fee uses this name.",
  "UNIQUE constraint failed: teams.org_id, teams.name, teams.season": "Another team uses this name in this season.",
};

/** Turns a rule the database enforced into an answer the user can act on. Anything unknown stays an internal error. */
export function brokenRule(error: unknown): AppError | null {
  const text = error instanceof Error ? error.message : "";
  const rule = Object.keys(RULES).find((key) => text.includes(key));
  return rule ? new AppError(409, rule.startsWith("plan:") ? "PLAN_LIMIT_REACHED" : "RULE_BROKEN", RULES[rule] ?? "") : null;
}
