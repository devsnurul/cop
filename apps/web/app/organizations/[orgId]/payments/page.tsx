"use client";

import { commitmentSchema, contributionSchema, formatUnits, fundSchema, payoutSchema, type Commitment } from "@cop/contracts";
import { useState, type ReactNode } from "react";
import { z } from "zod";
import { Empty, Loaded, Loading } from "@/components/app-ui";
import { add, Figures, Meter } from "@/components/figures";
import { choices, Filters, Pick } from "@/components/filters";
import { Ask, chosen, methodName, METHODS, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { ReportPayment } from "@/components/report-payment";
import { Tabs } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDay, todayIn } from "@/lib/dates";
import { UploadContributions } from "./upload";

const KINDS = { withdrawal: "Withdrawal", capital_return: "Return of capital", distribution: "Share of profit" };
const reasonForm = z.object({ reason: z.string().trim().min(3, "Give a reason.") });
const none = z.object({});
const payForm = z.object({ paidOn: chosen("Choose a date."), method: z.enum(["bank_transfer", "cheque", "cash", "other"]), reference: z.string().trim().min(2, "Enter the bank or receipt reference.") });

const useCommitments = () => useOrgQuery("/commitments", z.array(commitmentSchema));
const useContributions = () => useOrgQuery("/contributions", z.array(contributionSchema));
const usePayouts = () => {
  const { can } = useOrganization();
  return useOrgQuery("/payouts", z.array(payoutSchema), can("payment.read"));
};
const isOpen = (c: Commitment) => !c.cancelled && c.outstanding !== "0";
const sum = (list: { amount: string }[]) => add(list.map((x) => x.amount)).toString();

export default function Page() {
  const { can } = useOrganization();
  const [person, setPerson] = useState("");
  const [commitments, contributions, payouts] = [useCommitments(), useContributions(), usePayouts()];
  const people = choices("Everyone", [...(commitments.data ?? []), ...(contributions.data ?? []), ...(payouts.data ?? [])].map((x) => ({ value: x.shareholderId, label: x.legalName })));
  return (
    <>
      <Totals person={person} />
      {(["contribution.create", "contribution.read", "shareholder.read", "fund.read"] as const).every(can) && <UploadContributions />}
      {people.length > 2 && <Filters><Pick label="Shareholder" value={person} options={people} onChange={setPerson} /></Filters>}
      <Tabs
        label="Payments"
        tabs={[
          { value: "due", label: "Still to pay", count: commitments.data?.filter((c) => isOpen(c) && (!person || c.shareholderId === person)).length, content: <Commitments person={person} /> },
          { value: "received", label: "Money paid in", content: <Contributions person={person} /> },
          ...(can("payment.read") ? [{ value: "out", label: "Money to shareholders", count: payouts.data?.filter((p) => !p.paidOn && (!person || p.shareholderId === person)).length, content: <Payouts person={person} /> }] : []),
        ]}
      />
    </>
  );
}

function Totals({ person }: { person: string }) {
  const { organization, can } = useOrganization();
  const [commitments, contributions, payouts] = [useCommitments(), useContributions(), usePayouts()];
  const today = todayIn(organization.timezone);
  if (commitments.isPending || contributions.isPending || payouts.isLoading) return <Loading />;
  const of = <T extends { shareholderId: string }>(list: T[] | undefined) => (list ?? []).filter((x) => !person || x.shareholderId === person);
  const open = of(commitments.data).filter(isOpen);
  const late = open.filter((c) => c.dueDate < today);
  const owed = of(payouts.data).filter((p) => !p.paidOn);
  return (
    <Card>
      <CardContent>
        <Figures
          items={[
            { label: "Still to pay", value: taka(add(open.map((c) => c.outstanding)).toString()), note: late.length > 0 ? <span className="text-destructive">{taka(add(late.map((c) => c.outstanding)).toString())} is overdue</span> : "Nothing is overdue" },
            { label: "Paid in", value: taka(sum(of(contributions.data))), note: "Confirmed by a second person" },
            ...(can("payment.read") ? [{ label: "Owed to shareholders", value: taka(sum(owed)), note: "Profit, withdrawals and returned capital" }] : []),
          ]}
        />
      </CardContent>
    </Card>
  );
}

/** One list with a status to choose, and what the rows shown add up to. */
function List<T>({ rows, total, filter, note, empty, children }: { rows: T[]; total: string; filter?: ReactNode; note?: string; empty: string; children: (row: T) => ReactNode }) {
  return (
    <div className="space-y-4">
      {(filter ?? note) && (
        <div className="flex flex-wrap items-end justify-between gap-4">
          {note && <p className="text-muted-foreground max-w-prose flex-1 basis-60 text-sm">{note}</p>}
          {filter}
        </div>
      )}
      {rows.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <Card>
          <CardContent>
            <ul className="divide-y">{rows.map(children)}</ul>
            <p role="status" className="flex flex-wrap justify-between gap-2 border-t pt-4 font-semibold tabular-nums"><span>{rows.length} shown</span><span>{total}</span></p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
function dueText(c: Commitment, today: string) {
  const left = days(today, c.dueDate);
  if (left === 0) return "Due today";
  return left > 0 ? `Due in ${left} ${left === 1 ? "day" : "days"}` : `${-left} ${left === -1 ? "day" : "days"} late`;
}

function Commitments({ person }: { person: string }) {
  const { organization, can } = useOrganization();
  const commitments = useCommitments();
  const funds = useOrgQuery("/funds", z.array(fundSchema), can("fund.read"));
  const [status, setStatus] = useState("open");
  const today = todayIn(organization.timezone);
  const tests: Record<string, (c: Commitment) => boolean> = {
    open: isOpen, late: (c) => isOpen(c) && c.dueDate < today, paid: (c) => !c.cancelled && c.outstanding === "0", cancelled: (c) => c.cancelled, all: () => true,
  };
  return (
    <Loaded query={commitments} empty="Nobody was asked for money yet. To ask, open a fund and choose Ask for money under Actions.">
      {(all) => {
        const rows = all.filter((c) => (!person || c.shareholderId === person) && tests[status]?.(c)).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || a.dueDate.localeCompare(b.dueDate));
        return (
          <List
            rows={rows}
            total={`${taka(add(rows.map((c) => c.outstanding)).toString())} still to pay`}
            empty={status === "open" ? "Nobody has anything left to pay." : "Nothing here."}
            note="What people agreed to pay into a fund. They can pay it in parts."
            filter={<Pick label="Status" value={status} onChange={setStatus} options={[{ value: "open", label: "Still to pay" }, { value: "late", label: "Overdue" }, { value: "paid", label: "Paid in full" }, { value: "cancelled", label: "Rest cancelled" }, { value: "all", label: "All" }]} />}
          >
            {(c) => (
              <li key={c.id} className="space-y-3 py-4 first:pt-0">
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                  <div className="min-w-0">
                    <h2 className="font-medium break-words">{c.legalName}</h2>
                    <p className="text-muted-foreground text-sm">{c.poolName}, due {formatDay(c.dueDate)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant={!isOpen(c) ? "outline" : c.dueDate < today ? "destructive" : "warning"}>{c.cancelled ? "Rest cancelled" : c.outstanding === "0" ? "Paid in full" : dueText(c, today)}</Badge>
                    <p className="text-lg font-semibold tabular-nums"><span className="sr-only">Outstanding: </span>{taka(c.outstanding)}</p>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Meter part={c.paid} whole={c.amount} />
                  <p className="text-muted-foreground text-sm tabular-nums">{taka(c.paid)} paid of {taka(c.amount)} agreed</p>
                </div>
                {isOpen(c) && (can("contribution.create") || can("fund.update")) && (
                  <div className="flex flex-wrap gap-2">
                    {can("contribution.create") && <ReportPayment poolId={c.poolId} ownershipMode={funds.data?.find((f) => f.id === c.poolId)?.ownershipMode} commitment={c} />}
                    {can("fund.update") && <Ask label="Cancel the rest" about={`${c.legalName}, ${c.poolName}, ${formatDay(c.dueDate)}`} variant="ghost" path="/commitments/cancel" schema={reasonForm} fields={[{ name: "reason", label: "Reason" }]} toBody={(v) => ({ commitmentId: c.id, ...v })} />}
                  </div>
                )}
              </li>
            )}
          </List>
        );
      }}
    </Loaded>
  );
}

function Contributions({ person }: { person: string }) {
  const { can } = useOrganization();
  const contributions = useContributions();
  const [status, setStatus] = useState("");
  return (
    <Loaded query={contributions} empty="No money was confirmed yet. To report a payment, open the fund and choose Report money paid in.">
      {(all) => {
        const rows = all.filter((c) => (!person || c.shareholderId === person) && (!status || c.awaitingUnits));
        return (
          <List
            rows={rows}
            total={`${taka(sum(rows))} paid in`}
            empty="Nothing here."
            note="Only money that someone confirmed is listed. A payment that waits for a decision is under Approvals."
            {...(all.some((c) => c.awaitingUnits) && { filter: <Pick label="Status" value={status} onChange={setStatus} options={[{ value: "", label: "All" }, { value: "waiting", label: "Waiting for units" }]} /> })}
          >
            {(c) => (
              <li key={c.id} className="space-y-2 py-4 first:pt-0">
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
                  <h2 className="min-w-0 font-medium break-words">{c.legalName}</h2>
                  <div className="flex items-center gap-3">
                    {c.awaitingUnits && <Badge variant="warning">Waiting for units</Badge>}
                    <p className="text-lg font-semibold tabular-nums">{taka(c.amount)}</p>
                  </div>
                </div>
                <p className="text-muted-foreground text-sm">
                  {c.poolName}, {formatDay(c.receivedOn)}. {methodName(c.method)}, reference {c.reference}.{c.units && ` Bought ${formatUnits(c.units)} units.`}
                </p>
                {c.awaitingUnits && can("contribution.create") && can("fund.update") && (
                  <Ask label="Issue the units" about={`${c.legalName}, ${taka(c.amount)}, ${c.reference}`} note="Use this once the fund has a recent valuation. The units are bought at that day's value." path="/contributions/issue-units" schema={none} fields={[]} toBody={() => ({ contributionId: c.id })} />
                )}
              </li>
            )}
          </List>
        );
      }}
    </Loaded>
  );
}

function Payouts({ person }: { person: string }) {
  const { organization, can } = useOrganization();
  const payouts = usePayouts();
  const [status, setStatus] = useState("open");
  const [kind, setKind] = useState("");
  const today = todayIn(organization.timezone);
  return (
    <Loaded query={payouts} empty="Nothing is owed or paid yet. Approved profit shares, withdrawals and returned capital appear here.">
      {(all) => {
        const rows = all
          .filter((p) => (!person || p.shareholderId === person) && (!kind || p.kind === kind) && (status === "all" || (status === "open") === (p.paidOn === null)))
          .sort((a, b) => Number(b.paidOn === null) - Number(a.paidOn === null) || (a.paidOn && b.paidOn ? b.paidOn.localeCompare(a.paidOn) : a.dueOn.localeCompare(b.dueOn)));
        return (
          <List
            rows={rows}
            total={`${taka(sum(rows))} ${status === "open" ? "to pay" : status === "paid" ? "paid" : "together"}`}
            empty={status === "open" ? "Nothing is left to pay." : "Nothing here."}
            note="Joint Venture doesn't move money. Pay from your bank, then report it here."
            filter={
              <div className="flex flex-wrap gap-3">
                <Pick label="Status" value={status} onChange={setStatus} options={[{ value: "open", label: "To pay" }, { value: "paid", label: "Paid" }, { value: "all", label: "All" }]} />
                <Pick label="For" value={kind} onChange={setKind} options={[{ value: "", label: "Everything" }, ...Object.entries(KINDS).map(([value, label]) => ({ value, label }))]} />
              </div>
            }
          >
            {(p) => (
              <li key={p.id} className="space-y-2 py-4 first:pt-0">
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
                  <h2 className="min-w-0 font-medium break-words">{p.legalName}</h2>
                  <div className="flex items-center gap-3">
                    <Badge variant={p.paidOn ? "success" : p.dueOn < today ? "destructive" : "warning"}>{p.paidOn ? "Paid" : p.dueOn < today ? "Overdue" : "To pay"}</Badge>
                    <p className="text-lg font-semibold tabular-nums">{taka(p.amount)}</p>
                  </div>
                </div>
                <p className="text-muted-foreground text-sm">
                  {KINDS[p.kind]}{p.poolName && ` from ${p.poolName}`}. {p.paidOn ? `Paid ${formatDay(p.paidOn)}, reference ${p.reference ?? ""}.` : `Due ${formatDay(p.dueOn)}.`}
                </p>
                {/* Only people who also work with everyone's payments can pay, and the API checks it. */}
                {!p.paidOn && can("payment.create") && can("report.read") && (
                  <Ask
                    label="Report that this was paid"
                    about={`${p.legalName}, ${taka(p.amount)}, ${formatDay(p.dueOn)}`}
                    note={`${taka(p.amount)} to ${p.legalName}. Report it after the money left your bank.`}
                    path="/payouts/pay"
                    schema={payForm}
                    fields={[{ name: "paidOn", label: "Paid on", type: "date", value: today }, { name: "method", label: "How", options: METHODS }, { name: "reference", label: "Reference" }]}
                    toBody={(v) => ({ payoutId: p.id, ...v })}
                  />
                )}
              </li>
            )}
          </List>
        );
      }}
    </Loaded>
  );
}
