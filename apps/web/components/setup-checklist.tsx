"use client";

import { dashboardSchema, fundSchema, memberSchema, shareholderSchema } from "@cop/contracts";
import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** The first steps of a new organization, for the people who can do them all. It disappears when they are done. */
export function SetupChecklist() {
  const { organization, can } = useOrganization();
  const key = `setup-hidden-${organization.id}`;
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(key) !== null;
    } catch {
      return false;
    }
  });
  const show = !hidden && (["member.read", "application.approve", "shareholder.create", "fund.create", "contribution.create", "report.read"] as const).every(can);
  const members = useOrgQuery("/memberships", z.array(memberSchema), show).data;
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema), show).data;
  const funds = useOrgQuery("/funds", z.array(fundSchema), show).data;
  const dashboard = useOrgQuery("/analytics/dashboard", dashboardSchema, show).data;
  if (!show || !members || !shareholders || !funds || !dashboard) return null;

  const steps = [
    { done: true, title: "Create the organization", text: "", path: "" },
    {
      done: members.some((m) => m.id !== organization.myMembershipId && m.status === "active" && m.roles.length > 0),
      title: "Add a second person and give them a role",
      text: `They apply with the short name "${organization.slug}". Nobody can approve their own request, so you need someone else for every money decision.`,
      path: "/members",
    },
    { done: shareholders.length > 0, title: "Register the shareholders", text: "Everyone who puts in money needs a shareholder record.", path: "/shareholders" },
    { done: funds.length > 0, title: "Open a fund", text: "This is where the money comes together.", path: "/funds" },
    { done: dashboard.totals.capital !== "0", title: "Record the first payment", text: "Open the fund and enter what someone paid in.", path: "/funds" },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  const next = steps.find((s) => !s.done);
  const hide = () => {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // The browser blocks storage, so it is hidden until the next visit.
    }
    setHidden(true);
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Set up {organization.name}</h2></CardTitle>
        <CardDescription>{done} of {steps.length} steps done</CardDescription>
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
