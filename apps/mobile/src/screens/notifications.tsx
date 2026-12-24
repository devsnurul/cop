import { BadgeCheck, Banknote, Bell, CircleCheckBig, HandCoins, Megaphone, ShieldAlert } from "../ui/icons";
import { doneSchema, myChannelsSchema, NOTIFICATION_KINDS, notificationListSchema, notificationPreferencesSchema, phoneInputSchema, type NotificationKind } from "@cop/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Switch, View } from "react-native";
import type { z } from "zod";
import { ORIGIN } from "../env";
import { placeOf } from "../lib/access";
import { hereDay, hereTime } from "../lib/dates";
import { useOrganizations } from "../lib/organization";
import { useApiQuery, useChange } from "../lib/session";
import { useGo } from "../navigation";
import { Button, Card, Empty, Failure, Field, fieldError, IconTile, List, Loaded, openWebsite, Row, Screen, Section, Txt, useAction } from "../ui/kit";
import { NOTIFICATION_NAMES } from "../ui/records";
import { useTheme } from "../ui/theme";
import { useToast } from "../ui/toast";

type Notices = z.infer<typeof notificationListSchema>;
type Notice = { id: string; at: string; read: boolean; item?: Notices["items"][number]; account?: Notices["account"][number] };
const ICONS = { approval_needed: CircleCheckBig, request_decided: BadgeCheck, capital_call: HandCoins, money: Banknote, announcement: Megaphone };

export function Notifications() {
  const go = useGo();
  const list = useApiQuery("/notifications", notificationListSchema);
  const change = useChange();
  const read = useAction(() => change("POST", "/notifications/read", doneSchema));
  return (
    <Screen>
      {(list.data?.unread ?? 0) > 0 && <Button label={`Mark ${list.data?.unread === 1 ? "it" : `all ${list.data?.unread}`} as read`} kind="outline" busy={read.busy} onPress={read.start} />}
      <Failure error={read.error} />
      <Loaded query={list}>
        {({ account, items }) => {
          const all: Notice[] = [...account.map((n) => ({ ...n, account: n })), ...items.map((n) => ({ ...n, item: n }))].sort((x, y) => y.at.localeCompare(x.at));
          if (all.length === 0) return <Empty icon={Bell} title="Nothing yet">You hear here when something waits for you, or when your money changes.</Empty>;
          const days = new Map<string, Notice[]>();
          for (const n of all) days.set(hereDay(n.at), [...(days.get(hereDay(n.at)) ?? []), n]);
          return [...days].map(([day, notices]) => <Section key={day} title={day}><List>{notices.map((n) => <NoticeRow key={n.id} notice={n} />)}</List></Section>);
        }}
      </Loaded>
      <List><Row title="Choose what I hear about" about="Email and SMS" onPress={() => go.navigate("NotificationChoices")} /></List>
    </Screen>
  );
}

function NoticeRow({ notice: { at, read, item, account } }: { notice: Notice }) {
  const go = useGo();
  const { colors } = useTheme();
  const { choose, list, chosen } = useOrganizations();
  const open = () => {
    if (!item) return;
    const place = placeOf(item.path);
    if (!place || !list.data?.some((o) => o.id === place.orgId)) return openWebsite(item.path);
    const other = place.orgId !== chosen?.id;
    choose(place.orgId);
    // The tabs of another organization can differ, so they start again. The tab opens when that one has it.
    if (other) go.reset({ index: 0, routes: [{ name: "Main", params: { screen: place.tab } }] });
    else if (place.eventId) go.navigate("Event", { id: place.eventId });
    else go.navigate("Main", { screen: place.tab });
  };
  // Some notices about the account have a line that is only a link to this site, such as to stop a 2FA reset.
  const lines = (account?.body ?? "").split("\n").filter(Boolean);
  const link = lines.find((l) => l.startsWith(`${ORIGIN}/`));
  return (
    <Row
      left={<IconTile icon={item ? ICONS[item.kind] : ShieldAlert} size={40} />}
      title={<Txt weight={read ? 500 : 600}>{item?.title ?? account?.title}</Txt>}
      about={[...lines.filter((l) => l !== link), `${item?.organizationName ?? "Your account"}, ${hereTime(at)}`].join("\n")}
      right={!read && <View accessible accessibilityLabel="New" style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary }} />}
      {...(item ? { onPress: open } : link ? { web: true, onPress: () => openWebsite(link.slice(ORIGIN.length)) } : {})}
    />
  );
}

export function NotificationChoices() {
  const channels = useApiQuery("/notifications/channels", myChannelsSchema);
  return (
    <Screen>
      <Loaded query={channels}>
        {({ email, sms, phone }) => (
          <>
            {email && <Emails />}
            {(sms || phone !== "") && <Sms key={phone} phone={phone} />}
            {!email && !sms && phone === "" && <Empty icon={Bell} title="Only in the app and on the website">None of your organizations sends email or SMS, so there is nothing to choose.</Empty>}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

function Emails() {
  const { colors } = useTheme();
  const path = "/notifications/preferences";
  const choices = useApiQuery(path, notificationPreferencesSchema);
  const queries = useQueryClient();
  const change = useChange();
  const save = useAction(async (next: Record<NotificationKind, boolean>) => {
    const before = queries.getQueryData(["api", path]);
    queries.setQueryData(["api", path], next);
    try {
      await change("PUT", path, doneSchema, next);
    } catch (error) {
      queries.setQueryData(["api", path], before);
      throw error;
    }
  });
  return (
    <Section title="Also send me an email when">
      <Loaded query={choices}>
        {(data) => (
          <List>
            {NOTIFICATION_KINDS.map((kind) => (
              <Row key={kind} title={NOTIFICATION_NAMES[kind]} right={<Switch accessibilityLabel={NOTIFICATION_NAMES[kind]} value={data[kind]} disabled={save.busy} onValueChange={(on) => save.start({ ...data, [kind]: on })} trackColor={{ true: colors.primary, false: colors.input }} thumbColor="#ffffff" />} />
            ))}
          </List>
        )}
      </Loaded>
      <Failure error={save.error} />
      <Txt size="sm" color="muted">Emails about your account&apos;s security are always sent.</Txt>
    </Section>
  );
}

function Sms({ phone }: { phone: string }) {
  const change = useChange();
  const toast = useToast();
  const [text, setText] = useState(phone);
  const [tried, setTried] = useState(false);
  const checked = phoneInputSchema.safeParse({ phone: text });
  const save = useAction(async () => {
    setTried(true);
    if (!checked.success) return;
    await change("PUT", "/notifications/phone", doneSchema, checked.data);
    toast(checked.data.phone === "" ? "Your number is removed." : "Your number is saved.");
  });
  return (
    <Section title="SMS">
      <Card>
        <Txt color="muted">Add your number to get an SMS when your organization sends one. Everyone who manages it can see that you got a message, but not your number.</Txt>
        <Field label="Mobile number" value={text} onChangeText={setText} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" maxLength={30} hint="Such as 01712345678. Leave it empty to stop getting SMS." error={(tried ? checked.error?.issues[0]?.message : undefined) ?? fieldError(save.error, "phone")} />
        <Failure error={save.error} />
        <Button label="Save number" busy={save.busy} disabled={text === phone} onPress={save.start} />
      </Card>
    </Section>
  );
}
