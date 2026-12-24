import type { ApiError } from "@cop/contracts";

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

const RULES: Record<string, string> = {
  "plan: members": "This organization's plan has no room for another active member. Ask the platform for a larger plan.",
  "plan: funds": "This organization's plan has no room for another fund. Ask the platform for a larger plan.",
  "plan: storage": "This organization's plan has no storage left for this file. Ask the platform for a larger plan.",
  "distribution: another one is pending": "Another distribution for this is already waiting for approval.",
  "distribution: holdings changed after the record date": "Holdings changed today. Try again tomorrow.",
  "record: already paid": "This was already paid.",
  "record: a commitment can only be cancelled": "This commitment was already cancelled.",
  "record: the two lines do not match": "The amounts or accounts are different.",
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
};

/** Turns a rule the database enforced into an answer the user can act on. Anything unknown stays an internal error. */
export function brokenRule(error: unknown): AppError | null {
  const text = error instanceof Error ? error.message : "";
  const rule = Object.keys(RULES).find((key) => text.includes(key));
  return rule ? new AppError(409, rule.startsWith("plan:") ? "PLAN_LIMIT_REACHED" : "RULE_BROKEN", RULES[rule] ?? "") : null;
}
