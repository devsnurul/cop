"use client";

import { commitmentSchema, contributionSchema, formatUnits, payoutSchema } from "@cop/contracts";
import { z } from "zod";
import { Loaded, Section } from "@/components/app-ui";
import { Ask, chosen, methodName, METHODS, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { formatDay, todayIn } from "@/lib/dates";

const KINDS = { withdrawal: "Withdrawal", capital_return: "Return of capital", distribution: "Share of profit" };
const reasonForm = z.object({ reason: z.string().trim().min(3, "Give a reason.") });
const none = z.object({});
const payForm = z.object({ paidOn: chosen("Choose a date."), method: z.enum(["bank_transfer", "cheque", "cash", "other"]), reference: z.string().trim().min(2, "Enter the bank or receipt reference.") });
const ROW = "flex flex-wrap items-center justify-between gap-2";

export default function Page() {
  const { can } = useOrganization();
  return (
    <>
      {can("payment.read") && <Payouts />}
      <Commitments />
      <Contributions />
    </>
  );
}

function Payouts() {
  const { organization, can } = useOrganization();
  const payouts = useOrgQuery("/payouts", z.array(payoutSchema));
  return (
    <Section title="Money to shareholders">
      <p className="text-muted-foreground text-sm">Joint Venture doesn&apos;t move money. Pay from your bank, then report it here.</p>
      <Loaded query={payouts} empty="Nothing is owed or paid yet.">
        {(list) => (
          <ul className="divide-y">
            {list.map((p) => (
              <li key={p.id} className="space-y-2 py-3">
                <div className={ROW}>
                  <span><strong className="font-medium">{taka(p.amount)}</strong> to {p.legalName}</span>
                  <Badge variant={p.paidOn ? "outline" : "secondary"}>{p.paidOn ? "Paid" : "To pay"}</Badge>
                </div>
                <p className="text-muted-foreground text-sm">
                  {KINDS[p.kind]}{p.poolName && ` from ${p.poolName}`}. {p.paidOn ? `Paid ${formatDay(p.paidOn)}, reference ${p.reference ?? ""}.` : `Due ${formatDay(p.dueOn)}.`}
                </p>
                {/* Only people who also work with everyone's payments can pay, and the API checks it. */}
                {!p.paidOn && can("payment.create") && can("report.read") && (
                  <Ask
                    label="Report that this was paid"
                    path="/payouts/pay"
                    schema={payForm}
                    fields={[{ name: "paidOn", label: "Paid on", type: "date", value: todayIn(organization.timezone) }, { name: "method", label: "How", options: METHODS }, { name: "reference", label: "Reference" }]}
                    toBody={(v) => ({ payoutId: p.id, ...v })}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}

function Commitments() {
  const { organization, can } = useOrganization();
  const commitments = useOrgQuery("/commitments", z.array(commitmentSchema));
  const today = todayIn(organization.timezone);
  return (
    <Section title="Agreed to pay">
      <Loaded query={commitments} empty="Nobody was asked for money yet.">
        {(list) => (
          <ul className="divide-y">
            {list.map((c) => (
              <li key={c.id} className="space-y-2 py-3">
                <div className={ROW}>
                  <span>{c.legalName}, {c.poolName}</span>
                  <Badge variant={!c.cancelled && c.outstanding !== "0" && c.dueDate < today ? "destructive" : "outline"}>
                    {c.cancelled ? "Rest cancelled" : c.outstanding === "0" ? "Paid in full" : c.dueDate < today ? "Overdue" : "Open"}
                  </Badge>
                </div>
                <p className="text-muted-foreground text-sm">Agreed {taka(c.amount)}, paid {taka(c.paid)}, outstanding {taka(c.outstanding)}. Due {formatDay(c.dueDate)}.</p>
                {!c.cancelled && c.outstanding !== "0" && can("fund.update") && (
                  <Ask label="Cancel the rest" path="/commitments/cancel" schema={reasonForm} fields={[{ name: "reason", label: "Reason" }]} toBody={(v) => ({ commitmentId: c.id, ...v })} />
                )}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}

function Contributions() {
  const { can } = useOrganization();
  const contributions = useOrgQuery("/contributions", z.array(contributionSchema));
  return (
    <Section title="Money paid in">
      <p className="text-muted-foreground text-sm">Only money that someone confirmed is listed. To report money, open the fund.</p>
      <Loaded query={contributions} empty="No money was confirmed yet.">
        {(list) => (
          <ul className="divide-y">
            {list.map((c) => (
              <li key={c.id} className="space-y-2 py-3">
                <div className={ROW}>
                  <span><strong className="font-medium">{taka(c.amount)}</strong> from {c.legalName}</span>
                  {c.awaitingUnits && <Badge variant="secondary">Waiting for units</Badge>}
                </div>
                <p className="text-muted-foreground text-sm">
                  {c.poolName}, {formatDay(c.receivedOn)}. {methodName(c.method)}, reference {c.reference}.{c.units && ` Bought ${formatUnits(c.units)} units.`}
                </p>
                {c.awaitingUnits && can("contribution.create") && can("fund.update") && (
                  <Ask label="Issue the units" note="Use this once the fund has a recent valuation. The units are bought at that day's value." path="/contributions/issue-units" schema={none} fields={[]} toBody={() => ({ contributionId: c.id })} />
                )}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}
