"use client";

import { formatTaka, type auditEventSchema } from "@cop/contracts";
import type { z } from "zod";
import { ChevronDown } from "lucide-react";
import { formatDate } from "@/components/app-ui";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Event = z.infer<typeof auditEventSchema> & { organizationName?: string | null };

/** What someone did, after their name. A code that is not here is shown as plain words. */
const DID: Record<string, string> = {
  "account.created": "added an account to the books",
  "accounting.set_up": "set up accounting",
  "announcement.sent": "sent an announcement",
  "api_key.created": "created an API key",
  "api_key.refused": "used an API key that was refused",
  "api_key.revoked": "stopped an API key",
  "application.answered": "answered a question about their application",
  "application.information_requested": "asked an applicant a question",
  "application.withdrawn": "withdrew their application",
  "approval.approved": "approved a request",
  "approval.cancelled": "withdrew a request",
  "approval.delegated": "let someone else approve for them",
  "approval.delegation_removed": "stopped someone from approving for them",
  "approval.rejected": "rejected a request",
  "approval.requested": "asked for an approval",
  "auth.confirmed_with_google": "confirmed with Google that it was them",
  "auth.email_change_cancelled": "cancelled a change of email",
  "auth.email_change_requested": "asked to change their email",
  "auth.email_changed": "changed their email",
  "auth.mfa_disabled": "turned off 2FA",
  "auth.mfa_enabled": "turned on 2FA",
  "auth.mfa_locked": "entered too many wrong 2FA codes",
  "auth.mfa_reset": "had their 2FA reset",
  "auth.mobile_signed_in": "signed in with the mobile app",
  "auth.password_changed": "changed their password",
  "auth.password_reset": "chose a new password",
  "auth.recovery_approved": "approved a 2FA reset",
  "auth.recovery_code_used": "signed in with a recovery code",
  "auth.recovery_codes_replaced": "got new recovery codes",
  "auth.recovery_requested": "asked for a 2FA reset",
  "auth.recovery_stopped": "stopped a 2FA reset",
  "auth.session_ended": "signed out one of their devices",
  "auth.sign_in_method_added": "added a way to sign in",
  "auth.sign_in_method_removed": "removed a way to sign in",
  "auth.signed_in": "signed in",
  "committee.post_added": "added someone to the committee",
  "committee.post_ended": "ended a committee term",
  "connected_app.connected": "connected an app",
  "connected_app.refused": "used a connected app that was refused",
  "connected_app.revoked": "disconnected an app",
  "document.download_link": "downloaded a document",
  "document.rejected": "rejected a document",
  "document.uploaded": "uploaded a document",
  "document.verified": "checked a document",
  "event.attendance_saved": "noted who came to an event",
  "event.cancelled": "cancelled an event",
  "event.created": "planned an event",
  "event.replied": "answered an invitation to an event",
  "event.result_saved": "saved the result of a match",
  "event.updated": "changed an event",
  "fee_plan.created": "added a fee plan",
  "fee_plan.updated": "changed a fee plan",
  "fees.charged": "charged a fee",
  "fund.created": "created a fund",
  "grant.added": "gave or denied someone a permission",
  "grant.removed": "removed a single permission",
  "identity_number.viewed": "looked at an identity number",
  "investment.created": "added an investment",
  "invitation.accepted": "joined with an invitation link",
  "invitation.created": "created an invitation link",
  "invitation.revoked": "stopped an invitation link",
  "member.active": "let a member back in",
  "member.ended": "ended a membership",
  "member.suspended": "suspended a member",
  "organization.activated": "activated an organization",
  "organization.created": "created the organization",
  "organization.suspended": "suspended an organization",
  "organization.updated": "changed the organization's details",
  "people.imported": "imported people into the member register",
  "period.closed": "closed an accounting period",
  "period.opened": "opened an accounting period",
  "person.added": "added someone to the member register",
  "person.updated": "changed someone in the member register",
  "platform.administrator_added": "made someone an administrator",
  "platform.administrator_removed": "removed an administrator",
  "platform.announcement_added": "published an announcement",
  "platform.announcement_ended": "ended an announcement",
  "platform.organization_plan_changed": "changed an organization's plan",
  "platform.plan_saved": "saved a plan",
  "platform.user_deactivated": "deactivated a user",
  "platform.user_reactivated": "reactivated a user",
  "platform.user_signed_out": "signed a user out everywhere",
  "report.exported": "exported a report",
  "role.assigned": "gave someone a role",
  "role.created": "created a role",
  "role.deleted": "deleted a role",
  "role.removed": "took a role away",
  "role.updated": "changed a role",
  "share_class.created": "created a kind of share",
  "shareholder.representative_added": "added a nominee or representative",
  "shareholder.representative_ended": "removed a nominee or representative",
  "statement.imported": "imported bank lines",
  "statement.matched": "matched a bank line",
  "statement.unmatched": "undid a bank match",
  "team.created": "added a team",
  "team.players_changed": "changed the players of a team",
  "team.updated": "changed a team",
};
/** "maxUses" and "max_uses" become "max uses". */
const words = (code: string) => code.replaceAll(/[._]/g, " ").replaceAll(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function show(key: string, value: unknown): string {
  if (value === null || value === "") return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value !== "string") return typeof value === "number" ? String(value) : JSON.stringify(value);
  if (/^(amount|declared|price|value|cost)/i.test(key) && /^-?\d+$/.test(value)) return `৳${formatTaka(value)}`;
  return /^\d{4}-\d\d-\d\dT/.test(value) ? formatDate(value) : value;
}

export function AuditEvents({ events }: { events: Event[] }) {
  return (
    <ul className="divide-y">
      {events.map((e) => {
        const { reason, ...rest } = e.metadata;
        const details: [string, string][] = [
          ...Object.entries(rest).map(([key, value]): [string, string] => [capital(words(key)), show(key, value)]),
          ...(e.resourceId ? [[`${capital(words(e.resourceType ?? "record"))} ID`, e.resourceId] as [string, string]] : []),
        ];
        const line = (
          <>
            <span className="min-w-0 flex-1 break-words">
              <strong className="font-medium">{e.actorName ?? "The system"}</strong> {DID[e.action] ?? `${e.result === "denied" ? "was refused" : "did this"}: ${words(e.action)}`}
              {e.organizationName && <span className="text-muted-foreground">, {e.organizationName}</span>}
              {typeof reason === "string" && reason && <span className="text-muted-foreground block">Reason: {/^[a-z_]+$/.test(reason) ? words(reason) : reason}</span>}
            </span>
            {e.result === "denied" && <Badge variant="destructive">Refused</Badge>}
            <time dateTime={e.at} className="text-muted-foreground text-xs max-sm:order-last max-sm:w-full">{formatDate(e.at)}</time>
          </>
        );
        const row = "flex flex-wrap items-center gap-x-3 gap-y-1 py-3 sm:flex-nowrap";
        return (
          <li key={e.id} className="text-sm">
            {details.length === 0 ? <div className={cn(row, "pr-7")}>{line}</div> : (
              <details className="group">
                <summary className={cn(row, "hover:bg-accent -mx-2 list-none rounded-md px-2")}>
                  {line}
                  <ChevronDown aria-hidden className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <dl className="bg-background mb-3 grid gap-x-6 gap-y-1.5 rounded-lg border p-4 sm:grid-cols-[auto_1fr]">
                  {details.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 break-words max-sm:pb-1.5">{value}</dd></div>)}
                </dl>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
