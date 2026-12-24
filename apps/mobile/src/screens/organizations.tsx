import { Building2, Check } from "../ui/icons";
import { applicationSchema, applySchema, createdSchema, doneSchema, messageSchema, type Application, type OrganizationKind } from "@cop/contracts";
import { useState } from "react";
import { View } from "react-native";
import { z } from "zod";
import { formatMoment } from "../lib/dates";
import { useOrganizations } from "../lib/organization";
import { useApiQuery, useChange } from "../lib/session";
import { useGo } from "../navigation";
import { Badge, Button, Card, Empty, Failure, Field, fieldError, Initial, List, Loaded, Row, Screen, Section, Sheet, Txt, useAction, WebRow } from "../ui/kit";
import { useTheme } from "../ui/theme";
import { useToast } from "../ui/toast";

export const KIND: Record<OrganizationKind, string> = { investment: "Investment group", sports_club: "Sports club", club: "Social or cultural club", association: "Association or society", other: "Organization" };

export function Organizations() {
  const { list, chosen, choose } = useOrganizations();
  const go = useGo();
  const { colors } = useTheme();
  return (
    <Screen>
      <Loaded query={list} empty={<NoOrganization />}>
        {(all) => (
          <List>
            {all.map((o) => (
              <Row
                key={o.id} left={<Initial name={o.name} />} title={o.name} about={KIND[o.kind]} selected={o.id === chosen?.id} arrow={false}
                right={o.status === "suspended" ? <Badge label="Suspended" tone="destructive" /> : o.id === chosen?.id && <Check size={21} color={colors.primary} />}
                onPress={() => {
                  choose(o.id);
                  go.reset({ index: 0, routes: [{ name: "Main" }] });
                }}
              />
            ))}
          </List>
        )}
      </Loaded>
      <Join />
    </Screen>
  );
}

export const NoOrganization = () => <Empty icon={Building2} title="You are in no organization yet">Ask your group for its short name and apply below, or open the invitation link they sent you.</Empty>;

const APPLICATION: Record<Application["status"], string> = { submitted: "Waiting for review", info_requested: "Waiting for your answer", approved: "Approved", rejected: "Not approved", withdrawn: "Withdrawn" };

/** Joining and starting one, for the list and for someone who is in none. */
export function Join() {
  const applications = useApiQuery("/membership-applications", z.array(applicationSchema));
  const [applying, setApplying] = useState(false);
  // An approved one is in the list of organizations.
  const shown = (applications.data ?? []).filter((a) => a.status !== "approved" && a.status !== "withdrawn");
  return (
    <>
      {shown.length > 0 && <Section title="Your applications">{shown.map((a) => <MyApplication key={a.id} application={a} />)}</Section>}
      <Section title="Join or start one">
        <List>
          <Row title="Apply with a short name" about="Someone in the group reviews it." onPress={() => setApplying(true)} />
          <WebRow title="Start a new organization" about="On the website" path="/organizations" />
        </List>
      </Section>
      {applying && <Apply close={() => setApplying(false)} />}
    </>
  );
}

function Apply({ close }: { close: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [slug, setSlug] = useState("");
  const [message, setMessage] = useState("");
  const checked = applySchema.safeParse({ slug: slug.trim().toLowerCase(), message });
  const [tried, setTried] = useState(false);
  const problem = (name: string) => (tried ? checked.error?.issues.find((i) => i.path[0] === name)?.message : undefined);
  const send = useAction(async () => {
    setTried(true);
    if (!checked.success) return;
    await change("POST", "/membership-applications", createdSchema, checked.data);
    close();
    toast("Your application was sent.");
  });
  return (
    <Sheet title="Apply to join" about="Ask the group for its short name." onClose={close}>
      <Field label="Short name of the organization" value={slug} onChangeText={setSlug} autoCapitalize="none" autoCorrect={false} error={problem("slug") ?? fieldError(send.error, "slug")} />
      <Field label="Message" value={message} onChangeText={setMessage} multiline maxLength={2000} hint="Say who you are, so they recognize you." error={problem("message")} />
      <Failure error={send.error} />
      <Button label="Send application" busy={send.busy} onPress={send.start} />
    </Sheet>
  );
}

function MyApplication({ application: a }: { application: Application }) {
  const change = useChange();
  const toast = useToast();
  const [text, setText] = useState("");
  const [asking, setAsking] = useState(false);
  const path = `/membership-applications/${a.id}`;
  const answer = useAction(async () => {
    await change("POST", `${path}/answer`, doneSchema, messageSchema.parse({ message: text }));
    setText("");
    toast("Your answer was sent.");
  });
  const withdraw = useAction(async () => {
    await change("POST", `${path}/withdraw`, doneSchema);
    setAsking(false);
    toast("Your application is withdrawn.");
  });
  const open = a.status === "submitted" || a.status === "info_requested";
  return (
    <Card>
      <View style={{ gap: 6 }}>
        <Txt weight={600}>{a.organizationName}</Txt>
        <Badge label={APPLICATION[a.status]} tone={a.status === "info_requested" ? "warning" : "neutral"} />
      </View>
      {a.messages.map((m) => (
        <View key={m.at + m.body} style={{ gap: 1 }}>
          <Txt size="sm" color="muted">{m.fromApplicant ? "You" : a.organizationName}, {formatMoment(m.at)}</Txt>
          <Txt>{m.body}</Txt>
        </View>
      ))}
      {a.status === "info_requested" && (
        <>
          <Field label="Your answer" value={text} onChangeText={setText} multiline maxLength={2000} />
          <Failure error={answer.error} />
          <Button label="Send answer" busy={answer.busy} disabled={text.trim() === ""} onPress={answer.start} />
        </>
      )}
      {open && <Button label="Withdraw" kind="quiet" onPress={() => setAsking(true)} />}
      {asking && (
        <Sheet title="Withdraw this application?" about={a.organizationName} onClose={() => setAsking(false)}>
          <Failure error={withdraw.error} />
          <Button label="Yes, withdraw" kind="danger" busy={withdraw.busy} onPress={withdraw.start} />
          <Button label="Keep it" kind="quiet" onPress={() => setAsking(false)} />
        </Sheet>
      )}
    </Card>
  );
}
