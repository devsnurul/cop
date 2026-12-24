"use client";

import { createdSchema, formatTaka, fundSchema, parseTaka, type Account } from "@cop/contracts";
import { Plus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { SaveForm } from "@/components/app-ui";
import { BOX } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Button } from "@/components/ui/button";
import { ApiFailure, callApi } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Line = { accountId: string; debit: string; credit: string };
const EMPTY: Line = { accountId: "", debit: "", credit: "" };
const sum = (lines: Line[], side: "debit" | "credit") => lines.reduce((total, l) => total + BigInt(parseTaka(l[side]) ?? "0"), 0n);

export function EntryForm({ accounts, base }: { accounts: Account[]; base: string }) {
  const { organization, can } = useOrganization();
  const funds = useOrgQuery("/funds", z.array(fundSchema), can("fund.read"));
  const [poolId, setPoolId] = useState("");
  const [lines, setLines] = useState<Line[]>([EMPTY, EMPTY]);
  const change = (index: number, values: Partial<Line>) => setLines(lines.map((l, i) => (i === index ? { ...l, ...values } : l)));
  const [debit, credit] = [sum(lines, "debit"), sum(lines, "credit")];
  const difference = formatTaka((debit > credit ? debit - credit : credit - debit).toString());
  const schema = z.object({ date: z.string().min(1, "Choose a date."), description: z.string().trim().min(3, "Describe the entry.") });
  const send = async (values: z.infer<typeof schema>) => {
    if (lines.some((l) => l.accountId === "")) throw new ApiFailure("NO_ACCOUNT", "Choose an account for every line, or remove the lines you don't need.");
    if (debit !== credit) throw new ApiFailure("NOT_EQUAL", `Debits and credits must be equal. The difference is ${difference}.`);
    // Text that is not an amount is sent as it is, so the API refuses it instead of it being dropped here.
    const amount = (text: string) => (text.trim() === "" ? null : (parseTaka(text) ?? text));
    await callApi("POST", `${base}/entries`, createdSchema, { ...values, lines: lines.map((l) => ({ accountId: l.accountId, poolId: poolId || null, debit: amount(l.debit), credit: amount(l.credit) })) });
  };
  return (
    <>
      <p className="text-sm">Someone else must approve this before it is posted. Each line has a debit or a credit, in BDT.</p>
      {(funds.data ?? []).length > 0 && (
        <label className="grid gap-1 text-sm">
          Belongs to
          <select className={BOX} value={poolId} onChange={(e) => setPoolId(e.target.value)}>
            <option value="">The organization itself</option>
            {funds.data?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
      )}
      {/* It stays in sight under the title of the panel, however many lines there are. */}
      <div role="status" className="sticky top-15 z-10"><dl className="bg-background grid grid-cols-3 gap-3 rounded-lg border px-4 py-2.5 text-sm">
        <div><dt className="text-muted-foreground">Debits</dt><dd className="font-semibold tabular-nums">{formatTaka(debit.toString())}</dd></div>
        <div><dt className="text-muted-foreground">Credits</dt><dd className="font-semibold tabular-nums">{formatTaka(credit.toString())}</dd></div>
        <div>
          <dt className="text-muted-foreground">Difference</dt>
          <dd className={cn("font-semibold tabular-nums", debit === credit ? "text-success" : "text-destructive")}>{debit === credit ? "None" : difference}</dd>
        </div>
      </dl></div>
      {lines.map((line, i) => (
        <fieldset key={i} className="flex flex-wrap items-end gap-3 text-sm">
          <legend className="font-medium">Line {i + 1}</legend>
          <label className="grid min-w-52 flex-1 gap-1">
            Account
            <select className={`${BOX} w-full`} value={line.accountId} onChange={(e) => change(i, { accountId: e.target.value })}>
              <option value="">Choose…</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1">
            Debit
            <input inputMode="decimal" className={`${BOX} w-32 text-right`} value={line.debit} onChange={(e) => change(i, { debit: e.target.value })} />
          </label>
          <label className="grid gap-1">
            Credit
            <input inputMode="decimal" className={`${BOX} w-32 text-right`} value={line.credit} onChange={(e) => change(i, { credit: e.target.value })} />
          </label>
          {lines.length > 2 && (
            <button type="button" className="h-9 underline underline-offset-4" onClick={() => setLines(lines.filter((_, at) => at !== i))}>Remove line {i + 1}</button>
          )}
        </fieldset>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => setLines([...lines, EMPTY])}><Plus aria-hidden /> Add a line</Button>
      <SaveForm
        schema={schema}
        submitLabel="Send for approval"
        done="Sent for approval."
        fields={[{ name: "date", label: "Date", type: "date", value: todayIn(organization.timezone) }, { name: "description", label: "Description" }]}
        onSubmit={send}
      />
    </>
  );
}
