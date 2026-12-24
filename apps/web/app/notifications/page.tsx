"use client";

import { doneSchema, myChannelsSchema, NOTIFICATION_KINDS, notificationPreferencesSchema, phoneInputSchema, type notificationListSchema, type NotificationKind } from "@cop/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Banknote, CircleCheckBig, HandCoins, Megaphone, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import type { z } from "zod";
import { Empty, Failure, Loaded, SaveForm, Section } from "@/components/app-ui";
import { SignedIn } from "@/components/signed-in";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";
import { useNotifications } from "@/lib/session";
import { groupBy } from "@/lib/utils";

const KINDS: Record<NotificationKind, string> = {
  approval_needed: "Something waits for my approval", request_decided: "My request was approved or rejected", capital_call: "I am asked to pay an amount", money: "My money, units or shares changed", announcement: "Announcements",
};

export default function Page() {
  return (
    <SignedIn title="Notifications" about="What changed in your organizations and in your account.">
      {() => (
        <>
          <List />
          <Channels />
        </>
      )}
    </SignedIn>
  );
}

type Notices = z.infer<typeof notificationListSchema>;
type Notice = { id: string; at: string; read: boolean; item?: Notices["items"][number]; account?: Notices["account"][number] };
const ICONS = { approval_needed: CircleCheckBig, request_decided: BadgeCheck, capital_call: HandCoins, money: Banknote, announcement: Megaphone };

/** "Today", "Yesterday" or the date, in the reader's timezone. */
function dayName(iso: string) {
  const [day, today] = [new Date(iso), new Date()];
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return "Today";
  return day.toDateString() === yesterday.toDateString() ? "Yesterday" : day.toLocaleDateString(undefined, { dateStyle: "full" });
}

function List() {
  const queries = useQueryClient();
  const list = useNotifications();
  const unread = list.data?.unread ?? 0;
  // Opening the page counts as reading. What was new keeps its mark until the list loads again.
  const { mutate: markRead } = useMutation({
    mutationFn: () => callApi("POST", "/notifications/read", doneSchema),
    onSuccess: () => queries.setQueryData<Notices>(["notifications"], (old) => old && { ...old, unread: 0 }),
  });
  useEffect(() => {
    if (unread > 0) markRead();
  }, [unread, markRead]);
  return (
    <Section title="Latest">
      <Loaded query={list}>
        {({ account, items }) => {
          const all: Notice[] = [...account.map((n) => ({ ...n, account: n })), ...items.map((n) => ({ ...n, item: n }))].sort((x, y) => y.at.localeCompare(x.at));
          if (all.length === 0) return <Empty>Nothing yet. You hear here when something waits for you, or when your money changes.</Empty>;
          return groupBy(all, (n) => dayName(n.at)).map(([day, notices]) => (
            <section key={day} className="space-y-1">
              <h3 className="text-muted-foreground text-sm">{day}</h3>
              <ul className="divide-y">{notices.map((n) => <NoticeRow key={n.id} notice={n} />)}</ul>
            </section>
          ));
        }}
      </Loaded>
    </Section>
  );
}

function NoticeRow({ notice: { at, read, item, account } }: { notice: Notice }) {
  const Icon = item ? ICONS[item.kind] : ShieldAlert;
  return (
    <li className="flex items-start gap-3 py-3.5">
      <span aria-hidden className="bg-secondary text-secondary-foreground grid size-9 shrink-0 place-items-center rounded-lg"><Icon className="size-4.5" /></span>
      <div className="min-w-0 flex-1 space-y-0.5">
        {item ? <Link href={item.path} className="font-medium underline-offset-4 hover:underline">{item.title}</Link> : <p className="font-medium">{account?.title}</p>}
        {account && <NoticeText text={account.body} />}
        <p className="text-muted-foreground text-sm">{item?.organizationName ?? "Your account"}, {new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" })}</p>
      </div>
      {!read && <Badge>New</Badge>}
    </li>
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

/** Shown only for what one of the person's organizations can send. A saved number stays removable. */
function Channels() {
  const { data } = useQuery({ queryKey: ["notification-channels"], queryFn: () => callApi("GET", "/notifications/channels", myChannelsSchema) });
  if (!data) return null;
  const { email, sms, phone } = data;
  return (
    <>
      {email && <Emails />}
      {(sms || phone !== "") && (
        <Section title="SMS" about="Add your number to get an SMS when your organization sends one. Everyone who manages it can see that you got a message, but not your number.">
          <SaveForm
            key={phone}
            schema={phoneInputSchema}
            submitLabel="Save number"
            done="Saved."
            fields={[{ name: "phone", label: "Mobile number", type: "tel", autoComplete: "tel", value: phone, hint: "Such as 01712345678. Leave it empty to stop getting SMS." }]}
            onSubmit={(values) => callApi("PUT", "/notifications/phone", doneSchema, values)}
          />
        </Section>
      )}
    </>
  );
}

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
