"use client";

import { platformOverviewSchema } from "@cop/contracts";
import { CircleCheck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { z } from "zod";
import { formatDate, Loaded, Section } from "@/components/app-ui";
import { Figures } from "@/components/figures";
import { size, usePlatform } from "@/components/platform";
import { Card } from "@/components/ui/card";
import { DayChart } from "./day-chart";
import { ServiceStatus } from "../service-status";

type Overview = z.infer<typeof platformOverviewSchema>;
const LATE_MINUTES = 15;
const count = new Intl.NumberFormat("en-IN");
const waited = (minutes: number) => (minutes < 1 ? "less than a minute" : minutes === 1 ? "1 minute" : minutes < 60 ? `${minutes} minutes` : minutes < 120 ? "1 hour" : `${Math.floor(minutes / 60)} hours`);

export default function Page() {
  const overview = usePlatform("/overview", platformOverviewSchema, 60_000);
  return (
    <>
      <Loaded query={overview}>{(o) => <Health overview={o} />}</Loaded>
      <Section title="Services"><ServiceStatus /></Section>
    </>
  );
}

function Health({ overview: o }: { overview: Overview }) {
  const sum = (days: Overview["signUps"]) => days.reduce((total, d) => total + d.count, 0);
  return (
    <>
      <Attention overview={o} />
      <Section title="Right now">
        <Figures
          items={[
            { label: "Organizations", value: count.format(o.organizations), note: `${count.format(o.suspendedOrganizations)} suspended` },
            { label: "Users", value: count.format(o.users), note: `${count.format(o.deactivatedUsers)} deactivated` },
            { label: "Active today", value: count.format(o.activeUsers.at(-1)?.count ?? 0), note: "Signed in or changed something" },
            { label: "Stored files", value: size(o.storageBytes), note: o.documents === 1 ? "1 document" : `${count.format(o.documents)} documents` },
          ]}
        />
      </Section>
      <div className="grid gap-6 md:grid-cols-2">
        <Section title="New users" about={`${count.format(sum(o.signUps))} in the last 30 days`}><DayChart name="New users" days={o.signUps} /></Section>
        <Section title="Active users" about="People each day, for the last 30 days"><DayChart name="Active users" days={o.activeUsers} /></Section>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Emails and notices" about="Messages that wait to be sent">
          <Figures
            items={[
              { label: "Waiting", value: count.format(o.messagesWaiting), note: o.messagesWaiting === 0 ? "Everything was sent" : `The oldest for ${waited(o.oldestMessageMinutes)}` },
              { label: "Late", value: count.format(o.messagesFailed), note: "Not sent after an hour. Tried again every hour." },
            ]}
          />
        </Section>
        <Section title="Database" about="Everything except files">
          <Figures items={[{ label: "Size", value: size(o.databaseBytes) }, { label: "Last daily check", value: <span className="text-lg">{o.integrity ? formatDate(o.integrity.checkedAt) : "Not yet"}</span>, note: o.integrity ? (o.integrity.problems.length === 0 ? "No problems found" : "Problems found, see above") : "It runs every night" }]} />
        </Section>
      </div>
    </>
  );
}

/** What needs a person, or that nothing does. */
function Attention({ overview: o }: { overview: Overview }) {
  const link = "font-medium underline underline-offset-4";
  const items: { key: string; text: ReactNode }[] = [
    ...(o.integrity?.problems ?? []).map((p) => ({
      key: p.problem,
      text: <>The daily check found: {p.problem}. {p.orgIds.map((id, i) => <Link key={id} prefetch={false} href={`/platform/organizations?id=${id}`} className={`${link} mr-2`}>Organization {i + 1}</Link>)}Stop money movement there until this is explained.</>,
    })),
    ...(o.messagesFailed > 0 ? [{ key: "late", text: <>{count.format(o.messagesFailed)} messages are not delivered after an hour. Check that email sending works.</> }] : o.oldestMessageMinutes >= LATE_MINUTES ? [{ key: "slow", text: <>The oldest message has waited {waited(o.oldestMessageMinutes)}. Messages normally leave within a minute.</> }] : []),
    ...(o.pendingRecoveries > 0 ? [{ key: "resets", text: <><Link prefetch={false} href="/platform/resets" className={link}>{o.pendingRecoveries} 2FA {o.pendingRecoveries === 1 ? "reset" : "resets"}</Link> open. They need two administrators.</> }] : []),
  ];
  if (items.length === 0) {
    return <Card className="flex-row items-center gap-3 px-4 sm:px-6"><CircleCheck aria-hidden className="text-success size-5 shrink-0" /><p className="font-medium">Nothing needs your attention.</p></Card>;
  }
  return (
    <Card className="border-warning/40 gap-3 px-4 sm:px-6">
      <h2 className="flex items-center gap-2.5 text-lg font-semibold"><TriangleAlert aria-hidden className="text-warning size-5 shrink-0" /> Needs your attention</h2>
      <ul className="space-y-2 text-sm">{items.map((i) => <li key={i.key} className="break-words">{i.text}</li>)}</ul>
    </Card>
  );
}
