"use client";

import { distributionSchema } from "@cop/contracts";
import { Check, HandCoins, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { Empty, Loaded } from "@/components/app-ui";
import { add, Figures } from "@/components/figures";
import { Filters, matches, Pick, Search } from "@/components/filters";
import { Table, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDay } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { ShareProfit, useLimits } from "./share-profit";

type Distribution = z.infer<typeof distributionSchema>;
/** The API also stores "rejected" when the person who asked takes the request back. */
const STATUS = { draft: "Being prepared", pending: "Waiting for approval", approved: "Approved", rejected: "Not approved", cancelled: "Cancelled" };
/** More people than this are listed in a panel. */
const SHORT = 6;

export default function Page() {
  const { can } = useOrganization();
  const distributions = useOrgQuery("/distributions", z.array(distributionSchema));
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  return (
    <>
      {can("distribution.create") && <Available />}
      <p className="text-muted-foreground max-w-prose text-sm">Only realized profit can be shared. Gains on paper and people&apos;s own capital are never included.</p>
      <Loaded query={distributions} empty="No profit was shared yet. When an investment earns something, it can be shared here.">
        {(all) => {
          const list = all.filter((d) => (!status || d.status === status) && matches(`${d.targetName} ${d.lines.map((l) => l.legalName).join(" ")}`, text));
          return (
            <>
              {all.length > 3 && (
                <Filters>
                  <Search label="Find a fund or a person" value={text} onChange={setText} />
                  <Pick label="Status" value={status} onChange={setStatus} options={[{ value: "", label: "Every status" }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label }))]} />
                </Filters>
              )}
              {list.length === 0 ? <Empty>Nothing matches. Change the search or the status.</Empty> : <ul className="space-y-4">{list.map((d) => <Item key={d.id} distribution={d} />)}</ul>}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

/** What could be shared today, and the way to ask for it. */
function Available() {
  const limits = useLimits();
  return (
    <Card>
      <CardContent>
        <Loaded query={limits} empty="There is no fund or share class yet. Profit is shared from one of them.">
          {(list) => (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <Figures items={[{ label: "Realized profit that can be shared now", value: <span className="text-4xl">{taka(add(list.map((l) => l.distributable)).toString())}</span> }]} />
                <PanelButton label="Share profit" icon={HandCoins} variant="default" size="default" wide><ShareProfit limits={list} /></PanelButton>
              </div>
              <Table head={["Where", "Profit that can be shared now"]} rows={list.map((l) => [l.name, taka(l.distributable)])} />
            </div>
          )}
        </Loaded>
      </CardContent>
    </Card>
  );
}

function Item({ distribution: d }: { distribution: Distribution }) {
  const stopped = d.status === "rejected" || d.status === "cancelled";
  return (
    <li>
      <Card>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
            <div className="min-w-0">
              <h2 className="text-lg leading-snug font-semibold break-words">{d.targetName}</h2>
              <p className="text-muted-foreground text-sm">Based on who held what on {formatDay(d.recordDate)}. To be paid {formatDay(d.payOn)}.</p>
            </div>
            <div className="flex items-center gap-3">
              {stopped && <Badge variant="destructive">{STATUS[d.status]}</Badge>}
              <p className="text-2xl font-semibold tracking-tight tabular-nums"><span className="sr-only">Total: </span>{taka(d.declared)}</p>
            </div>
          </div>
          <Steps distribution={d} />
          {d.lines.length > SHORT ? <PanelButton label={`See all ${d.lines.length} people`} about={`${d.targetName}, ${formatDay(d.recordDate)}`} title={`${taka(d.declared)} from ${d.targetName}`} wide><Lines distribution={d} /></PanelButton> : <Lines distribution={d} />}
        </CardContent>
      </Card>
    </li>
  );
}

function Lines({ distribution: d }: { distribution: Distribution }) {
  const total = (key: "gross" | "withholding" | "net") => taka(add(d.lines.map((l) => l[key])).toString());
  return (
    <Table
      head={["Shareholder", "Share", "Withheld tax", "To receive"]}
      rows={d.lines.map((l) => [l.legalName, taka(l.gross), taka(l.withholding), taka(l.net)])}
      {...(d.lines.length > 1 && { foot: ["Together", total("gross"), total("withholding"), total("net")] })}
    />
  );
}

/** Calculated, approved, paid. The API doesn't say here whether the money was sent, so the last step points to Payments. */
function Steps({ distribution: d }: { distribution: Distribution }) {
  const { organization, can } = useOrganization();
  const approved = d.status === "approved";
  const stopped = d.status === "rejected" || d.status === "cancelled";
  const steps = [
    { name: "Calculated", done: d.status !== "draft", text: d.status === "draft" ? STATUS.draft : `${d.lines.length} ${d.lines.length === 1 ? "person" : "people"} shown` },
    { name: "Approved", done: approved, stopped, text: approved ? "Everyone needed agreed" : STATUS[d.status] },
    { name: "Paid", done: false, text: approved && can("payment.read") ? <Link href={`/organizations/${organization.id}/payments?tab=out`} prefetch={false} className="underline underline-offset-4">See who is paid</Link> : approved ? `Planned for ${formatDay(d.payOn)}` : stopped ? "Nothing is paid" : "After approval" },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol className="grid gap-3 sm:grid-cols-3" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s.name} aria-current={i === current && !stopped ? "step" : undefined} className={cn("flex gap-3 border-t-2 pt-3", s.done ? "border-primary" : i === current && !stopped ? "border-primary/40" : "border-border")}>
          <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold", s.done ? "bg-primary text-primary-foreground" : s.stopped ? "bg-destructive/10 text-destructive" : "border")}>
            {s.done ? <Check className="size-3.5" /> : s.stopped ? <X className="size-3.5" /> : i + 1}
          </span>
          <span className="min-w-0 text-sm"><span className="block font-medium">{s.name}{s.done && <span className="sr-only">, done</span>}</span><span className="text-muted-foreground block">{s.text}</span></span>
        </li>
      ))}
    </ol>
  );
}
