"use client";

import { doneSchema, NOTIFICATION_KINDS, notificationListSchema, notificationPreferencesSchema, type NotificationKind } from "@cop/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { ActionButton, Failure, formatDate, Loaded, Section } from "@/components/app-ui";
import { useProviders } from "@/components/google-button";
import { SignedIn } from "@/components/signed-in";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

const KINDS: Record<NotificationKind, string> = {
  approval_needed: "Something waits for my approval", request_decided: "My request was approved or rejected", capital_call: "I am asked to pay an amount", money: "My money, units or shares changed", announcement: "Announcements",
};

export default function Page() {
  return (
    <SignedIn title="Notifications" about="What changed in your organizations and in your account.">
      {() => (
        <>
          <List />
          <EmailChoice />
        </>
      )}
    </SignedIn>
  );
}

function List() {
  const list = useQuery({ queryKey: ["notifications"], queryFn: () => callApi("GET", "/notifications", notificationListSchema) });
  return (
    <Section title="Latest">
      <Loaded query={list}>
        {({ unread, account, items }) => (
          <>
            {unread > 0 && <ActionButton label="Mark all as read" run={() => callApi("POST", "/notifications/read", doneSchema)} />}
            {account.length > 0 && (
              <ul aria-label="About your account" className="divide-y border-b">
                {account.map((n) => (
                  <li key={n.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium">{n.title}</p>
                      <NoticeText text={n.body} />
                      <p className="text-muted-foreground text-sm">Your account, {formatDate(n.at)}</p>
                    </div>
                    {!n.read && <Badge variant="secondary">New</Badge>}
                  </li>
                ))}
              </ul>
            )}
            {items.length === 0 && account.length === 0 && <p className="text-muted-foreground">Nothing yet.</p>}
            <ul className="divide-y">
              {items.map((n) => (
                <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <Link href={n.path} className="font-medium underline-offset-4 hover:underline">{n.title}</Link>
                    <p className="text-muted-foreground text-sm">{n.organizationName}, {formatDate(n.at)}</p>
                  </div>
                  {!n.read && <Badge variant="secondary">New</Badge>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Loaded>
    </Section>
  );
}

/** A line that is only a link to this site can be opened. Some notices have one, to stop a 2FA reset. */
function NoticeText({ text }: { text: string }) {
  return text.split("\n").filter(Boolean).map((line, i) =>
    line.startsWith(`${window.location.origin}/`) ? (
      <a key={i} href={line} className="inline-block font-medium underline underline-offset-4">Open the link</a>
    ) : (
      <p key={i} className="text-sm break-words">{line}</p>
    ),
  );
}

const EmailChoice = () => (useProviders().data?.email ? <Emails /> : null);

function Emails() {
  const queries = useQueryClient();
  const key = ["notification-preferences"];
  const preferences = useQuery({ queryKey: key, queryFn: () => callApi("GET", "/notifications/preferences", notificationPreferencesSchema) });
  const save = useMutation({
    mutationFn: (values: Record<NotificationKind, boolean>) => callApi("PUT", "/notifications/preferences", doneSchema, values),
    onSettled: () => queries.invalidateQueries({ queryKey: key }),
  });
  return (
    <Section title="Also send me an email when">
      <Loaded query={preferences}>
        {(data) => (
          <fieldset disabled={save.isPending} className="space-y-2">
            <legend className="sr-only">Emails</legend>
            {NOTIFICATION_KINDS.map((kind) => (
              <label key={kind} className="flex items-center gap-2">
                <input type="checkbox" checked={data[kind]} onChange={(e) => save.mutate({ ...data, [kind]: e.target.checked })} />
                {KINDS[kind]}
              </label>
            ))}
          </fieldset>
        )}
      </Loaded>
      <Failure error={save.error} />
      <p className="text-muted-foreground text-sm">Emails about your account&apos;s security are always sent.</p>
    </Section>
  );
}
