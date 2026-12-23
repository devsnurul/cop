"use client";

import { createdSchema, distributionLimitsSchema, distributionSchema, parseTaka } from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { Disclosure, Loaded, SaveForm, Section } from "@/components/app-ui";
import { chosen, Table, taka, takaText, toPoisha, useAmounts, usePeople } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

const STATUS = { draft: "Being prepared", pending: "Waiting for approval", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" };

export default function Page() {
  const { can } = useOrganization();
  const distributions = useOrgQuery("/distributions", z.array(distributionSchema));
  return (
    <>
      <Section title="Distributions">
        <p className="text-muted-foreground text-sm">Only realized profit can be shared. Gains on paper and people&apos;s own capital are never included.</p>
        <Loaded query={distributions} empty="No profit was shared yet.">
          {(list) => (
            <ul className="divide-y">
              {list.map((d) => (
                <li key={d.id} className="space-y-3 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-medium">{taka(d.declared)} from {d.targetName}</h3>
                    <Badge variant={d.status === "pending" ? "secondary" : "outline"}>{STATUS[d.status]}</Badge>
                  </div>
                  <p className="text-muted-foreground text-sm">Based on who held what on {formatDay(d.recordDate)}. To be paid {formatDay(d.payOn)}.</p>
                  <Table head={["Shareholder", "Share", "Withheld tax", "To receive"]} rows={d.lines.map((l) => [l.legalName, taka(l.gross), taka(l.withholding), taka(l.net)])} />
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Section>
      {can("distribution.create") && <Share />}
    </>
  );
}

const form = z.object({
  target: chosen("Choose where the profit comes from."), declared: takaText, payOn: chosen("Choose a date."),
  withholding: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter a percentage, such as 0 or 7.5."), reason: z.string().trim().min(3, "Give a reason."),
});
/** "7.5" becomes 750, without decimals in between. */
const basisPoints = (text: string) => Number(parseTaka(text) ?? "0");

function Share() {
  const { organization } = useOrganization();
  const limits = useOrgQuery("/distributions/limits", distributionLimitsSchema);
  const { inputs, lines, wrong, total, clear } = useAmounts(usePeople());
  const [byHand, setByHand] = useState(false);
  return (
    <Section title="Share profit">
      <Loaded query={limits} empty="There is no fund or share class yet.">
        {(list) => (
          <>
            <Table head={["Where", "Profit that can be shared now"]} rows={list.map((l) => [l.name, taka(l.distributable)])} />
            <Disclosure label="Prepare a distribution">
              <p className="text-sm">It is split by units or shares unless you enter amounts yourself. Units can&apos;t be bought or withdrawn from the fund until it is decided.</p>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={byHand} onChange={(e) => setByHand(e.target.checked)} />
                Enter each person&apos;s amount myself
              </label>
              {byHand && (
                <>
                  {inputs}
                  <p role="status" className="text-sm">{wrong ? `The amount for ${wrong} can't be read.` : `These add up to ${taka(total)}. That must equal the total below.`}</p>
                </>
              )}
              <SaveForm
                schema={form}
                submitLabel="Send for approval"
                done="Sent for approval."
                fields={[
                  { name: "target", label: "From", options: list.map((l) => ({ value: `${l.targetType}:${l.targetId}`, label: l.name })) },
                  { name: "declared", label: "Total to share (BDT)" },
                  { name: "withholding", label: "Tax to withhold (%)", value: "0", hint: "Ask your accountant which rate applies." },
                  { name: "payOn", label: "Pay on", type: "date", value: todayIn(organization.timezone) },
                  { name: "reason", label: "Reason" },
                ]}
                onSubmit={async ({ target, declared, withholding, ...v }) => {
                  const [targetType, targetId] = target.split(":");
                  await callApi("POST", `/organizations/${organization.id}/distributions`, createdSchema, {
                    ...v, targetType, targetId, declared: toPoisha(declared), withholdingBp: basisPoints(withholding), manualLines: byHand ? lines : null,
                  });
                  clear();
                }}
              />
            </Disclosure>
          </>
        )}
      </Loaded>
    </Section>
  );
}
