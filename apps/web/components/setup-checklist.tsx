"use client";

import { accountSchema, clubEventSchema, dashboardSchema, feePlanSchema, fundSchema, memberSchema, personSchema, shareholderSchema, type Permission } from "@cop/contracts";
import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const INVESTING: Permission[] = ["member.read", "application.approve", "shareholder.create", "fund.create", "contribution.create", "report.read"];
const CLUB: Permission[] = ["member.read", "application.approve", "journal_entry.read", "period.close", "person.manage", "club_money.create", "event.manage"];

/** The first steps of a new organization, for the people who can do them all. Null when they are done, hidden or not for this person. */
export function useSetup() {
  const { organization, can } = useOrganization();
  const key = `setup-hidden-${organization.id}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) !== null;
    } catch {
      return false;
    }
  });
  const investing = organization.features.includes("investing");
  const show = !hidden && (investing ? INVESTING : CLUB).every(can);
  const [invests, people, plansEvents] = [show && investing, show && !investing && organization.features.includes("people"), show && !investing && organization.features.includes("events")];
  const members = useOrgQuery("/memberships", z.array(memberSchema), show);
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema), invests);
  const funds = useOrgQuery("/funds", z.array(fundSchema), invests);
  const dashboard = useOrgQuery("/analytics/dashboard", dashboardSchema, invests);
  const accounts = useOrgQuery("/accounting/accounts", z.array(accountSchema), show && !investing);
  const register = useOrgQuery("/people", z.array(personSchema), people);
  const plans = useOrgQuery("/fee-plans", z.array(feePlanSchema), people);
  // From long ago, so a club without recent events is not asked to plan its first one again.
  const events = useOrgQuery("/events?from=2000-01-01T00:00:00.000Z", z.array(clubEventSchema), plansEvents);
  if (!show) return null;
  const asked = [members, ...(investing ? [shareholders, funds, dashboard] : [accounts, ...(people ? [register, plans] : []), ...(plansEvents ? [events] : [])])];
  if (asked.some((q) => q.isPending)) return "loading";
  if (!members.data || asked.some((q) => !q.data)) return null;

  const steps = [
    { done: true, title: "Create the organization", text: "", path: "" },
    {
      done: members.data.some((m) => m.id !== organization.myMembershipId && m.status === "active" && m.roles.length > 0),
      title: "Add a second person and give them a role",
      text: `They apply with the short name "${organization.slug}". Nobody can approve their own request, so you need someone else for every money decision.`,
      path: "/members",
    },
    ...(investing ? [
      { done: shareholders.data?.length !== 0, title: "Register the shareholders", text: "Everyone who puts in money needs a shareholder record.", path: "/shareholders" },
      { done: funds.data?.length !== 0, title: "Open a fund", text: "This is where the money comes together.", path: "/funds" },
      { done: dashboard.data?.totals.capital !== "0", title: "Record the first payment", text: "Open the fund and enter what someone paid in.", path: "/funds" },
    ] : [
      { done: accounts.data?.length !== 0, title: "Set up accounting", text: "Choose the first and last day of your year. Every payment needs this.", path: "/accounting" },
      ...(people ? [
        { done: register.data?.length !== 0, title: "Add your members", text: "Type them in, or import a list from a file. They need no account.", path: "/people" },
        { done: plans.data?.length !== 0, title: "Make a fee plan", text: "Such as a monthly fee. You can charge it to everyone at once.", path: "/fees?tab=plans" },
      ] : []),
      ...(plansEvents ? [{ done: events.data?.length !== 0, title: "Plan the first event", text: "A practice, a match or a meeting.", path: "/events" }] : []),
    ]),
  ];
  const hide = () => {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // The browser blocks storage, so it is hidden until the next visit.
    }
    setHidden(true);
  };
  return steps.every((s) => s.done) ? null : { steps, hide };
}

export function SetupChecklist({ setup: { steps, hide } }: { setup: Exclude<ReturnType<typeof useSetup>, "loading" | null> }) {
  const { organization } = useOrganization();
  const next = steps.find((s) => !s.done);
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Set up {organization.name}</h2></CardTitle>
        <CardDescription>{steps.filter((s) => s.done).length} of {steps.length} steps done</CardDescription>
        <CardAction><Button variant="ghost" size="sm" onClick={hide}>Hide</Button></CardAction>
      </CardHeader>
      <CardContent>
        <ol className="divide-y">
          {steps.map((step, i) => (
            <li key={step.title} className="flex items-start gap-3 py-3">
              <span aria-hidden className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold", step.done ? "bg-primary text-primary-foreground" : "border")}>
                {step.done ? <Check className="size-3.5" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <p className={cn("font-medium", step.done && "text-muted-foreground")}>{step.title}{step.done && <span className="sr-only">, done</span>}</p>
                {step === next && (
                  <>
                    <p className="text-muted-foreground text-sm">{step.text}</p>
                    <Button asChild size="sm"><Link href={`/organizations/${organization.id}${step.path}`} prefetch={false}>Go there <ArrowRight aria-hidden /></Link></Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
