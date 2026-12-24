"use client";

import { announcementListSchema, approvalListSchema, shareholderSchema } from "@cop/contracts";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { formatDate, Loading, Section } from "@/components/app-ui";
import { taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { SetupChecklist, useSetup } from "@/components/setup-checklist";
import { Statement } from "@/components/statement";
import { Tabs } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NAMES } from "./approvals/describe";
import { Club, useClubParts } from "./club";
import { Numbers } from "./numbers";

export default function Page() {
  const { organization, can } = useOrganization();
  const investing = organization.features.includes("investing");
  const parts = useClubParts();
  const club = parts.money || parts.own || parts.events;
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema), investing && can("shareholder.read"));
  const mine = (shareholders.data ?? []).filter((s) => s.membershipId === organization.myMembershipId && s.status === "active");
  const setup = useSetup();
  const waiting = useWaiting();
  useAnnouncements(); // Asked for now, so it doesn't wait for the others.
  // These stand above the rest, or decide if there are tabs. Shown later, they would push down what someone is already reading.
  if (setup === "loading" || waiting.isPending || shareholders.isLoading) return <Loading page />;
  const tabs = [
    ...(investing && can("report.read") ? [{ value: "organization", label: "The organization", content: <Numbers /> }] : []),
    ...(mine.length > 0 ? [{ value: "mine", label: "My share", content: mine.map((s) => <Statement key={s.id} shareholderId={s.id} own />) }] : []),
  ];
  return (
    <>
      <div className="space-y-6 empty:hidden print:hidden">
        {setup && <SetupChecklist setup={setup} />}
        <Waiting />
      </div>
      <Tabs label="Overview" tabs={tabs} />
      {club && <Club />}
      {tabs.length === 0 && !club && (
        <Section title="Welcome">
          <p>You are a member. What you can do here depends on the role someone gives you.{investing && " A shareholder record is separate from membership."}</p>
        </Section>
      )}
      <div className="empty:hidden print:hidden"><Announcements /></div>
    </>
  );
}

const useWaiting = () => useOrgQuery("/approvals?status=pending", approvalListSchema);
const useAnnouncements = () => useOrgQuery("/announcements", announcementListSchema);

/** What this person can decide now, and what they asked for themselves. */
function Waiting() {
  const { organization, userId } = useOrganization();
  const list = useWaiting().data ?? [];
  if (list.length === 0) return null;
  return (
    <Card className="border-primary/40">
      <CardHeader>
        <CardTitle><h2>{list.length === 1 ? "1 request is" : `${list.length} requests are`} waiting for a decision</h2></CardTitle>
        <CardDescription>Nothing happens until someone else approves it.</CardDescription>
        <CardAction><Button asChild size="sm"><Link href={`/organizations/${organization.id}/approvals`} prefetch={false}>Review <ArrowRight aria-hidden /></Link></Button></CardAction>
      </CardHeader>
      <CardContent>
        <ul className="divide-y text-sm">
          {list.slice(0, 3).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 last:pb-0">
              <span className="min-w-0"><span className="font-medium">{NAMES[r.operation]}</span> <span className="text-muted-foreground">by {r.createdBy === userId ? "you" : r.createdByName}</span></span>
              <span className="flex items-center gap-3">
                {r.overdue && <Badge variant="destructive">Overdue</Badge>}
                {r.amount !== null && <span className="font-medium tabular-nums">{taka(r.amount)}</span>}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Announcements() {
  const list = useAnnouncements().data ?? [];
  if (list.length === 0) return null;
  return (
    <Section title="Announcements">
      <ul className="divide-y">
        {list.slice(0, 5).map((a) => (
          <li key={a.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
            <h3 className="font-medium">{a.title}</h3>
            <p className="break-words whitespace-pre-line">{a.body}</p>
            <p className="text-muted-foreground text-sm">{a.authorName}, {formatDate(a.at)}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
