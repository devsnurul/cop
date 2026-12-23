"use client";

import {
  accountInputSchema, accountSchema, createdSchema, doneSchema, entrySchema, formatTaka, fundSchema, parseTaka, periodInputSchema, periodSchema, reasonSchema,
  reversalInputSchema, trialBalanceSchema, type Account, type Entry,
} from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Disclosure, Loaded, SaveForm, Section } from "@/components/app-ui";
import { BOX, SOURCES } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

const AMOUNT = "py-2 pl-4 text-right tabular-nums whitespace-nowrap";
const TYPES: Record<Account["type"], string> = { asset: "Asset", liability: "Liability", equity: "Equity", income: "Income", expense: "Expense" };
const show = (poisha: string) => (poisha === "0" ? "" : formatTaka(poisha));

export default function Page() {
  const { organization, can } = useOrganization();
  const accounts = useOrgQuery("/accounting/accounts", z.array(accountSchema));
  const base = `/organizations/${organization.id}/accounting`;
  return (
    <Loaded query={accounts}>
      {(list) =>
        list.length > 0 ? (
          <>
            <TrialBalance />
            <Entries accounts={list} base={base} />
            <Periods base={base} />
            <Accounts accounts={list} base={base} />
          </>
        ) : (
          <Section title="Set up accounting">
            <p>This creates a standard list of accounts, and the first period that entries can be dated in.</p>
            {can("period.close") ? <PeriodForm path={`${base}/setup`} submitLabel="Set up accounting" done="Accounting is ready." /> : <p>Ask someone who manages accounting periods to do this.</p>}
          </Section>
        )
      }
    </Loaded>
  );
}

const PeriodForm = ({ path, submitLabel, done }: { path: string; submitLabel: string; done: string }) => (
  <SaveForm
    schema={periodInputSchema}
    submitLabel={submitLabel}
    done={done}
    fields={[{ name: "startDate", label: "First day", type: "date" }, { name: "endDate", label: "Last day", type: "date" }]}
    onSubmit={(values) => callApi("POST", path, doneSchema, values)}
  />
);

function TrialBalance() {
  const { organization } = useOrganization();
  const [date, setDate] = useState(() => todayIn(organization.timezone));
  const balance = useOrgQuery(`/accounting/trial-balance?date=${date}`, trialBalanceSchema, date !== "");
  return (
    <Section title="Trial balance (BDT)">
      <label className="flex items-center gap-2 text-sm">
        On
        <input type="date" className={BOX} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      {date !== "" && (
        <Loaded query={balance}>
          {(data) => (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th scope="col" className="py-2 text-left font-medium">Account</th>
                    <th scope="col" className={`${AMOUNT} font-medium`}>Debit</th>
                    <th scope="col" className={`${AMOUNT} font-medium`}>Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {data.accounts.filter((a) => a.debit !== "0" || a.credit !== "0").map((a) => (
                    <tr key={a.id} className="border-b">
                      <td className="py-2">{a.code} {a.name}</td>
                      <td className={AMOUNT}>{show(a.debit)}</td>
                      <td className={AMOUNT}>{show(a.credit)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-medium">
                    <th scope="row" className="py-2 text-left font-medium">Total</th>
                    <td className={AMOUNT}>{formatTaka(data.totalDebit)}</td>
                    <td className={AMOUNT}>{formatTaka(data.totalCredit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Loaded>
      )}
    </Section>
  );
}

function Entries({ accounts, base }: { accounts: Account[]; base: string }) {
  const { can } = useOrganization();
  const [accountId, setAccountId] = useState("");
  const [before, setBefore] = useState<number | null>(null);
  const entries = useOrgQuery(`/accounting/entries?${new URLSearchParams({ ...(accountId && { accountId }), ...(before && { before: String(before) }) }).toString()}`, z.array(entrySchema));
  return (
    <Section title="Entries">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Account
        <select
          className={`${BOX} max-w-full`}
          value={accountId}
          onChange={(e) => {
            setAccountId(e.target.value);
            setBefore(null);
          }}
        >
          <option value="">All</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
        </select>
      </label>
      <Loaded query={entries} empty="No entries yet.">
        {(list) => (
          <>
            <ul className="divide-y">{list.map((e) => <EntryRow key={e.id} entry={e} base={base} />)}</ul>
            <div className="flex gap-2">
              {before !== null && <Button size="sm" variant="outline" onClick={() => setBefore(null)}>Newest</Button>}
              {list.length === 50 && <Button size="sm" variant="outline" onClick={() => setBefore(list.at(-1)?.entryNo ?? null)}>Older</Button>}
            </div>
          </>
        )}
      </Loaded>
      {can("journal_entry.create") && (
        <Disclosure label="Add an entry by hand">
          <EntryForm accounts={accounts.filter((a) => !a.control)} base={base} />
        </Disclosure>
      )}
    </Section>
  );
}

function EntryRow({ entry, base }: { entry: Entry; base: string }) {
  const { organization, can } = useOrganization();
  return (
    <li className="space-y-2 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{entry.entryNo}. {entry.description}</h3>
        <div className="flex gap-2">
          {entry.reversed && <Badge variant="outline">Reversed</Badge>}
          <Badge variant="outline">{SOURCES[entry.sourceType] ?? entry.sourceType}</Badge>
        </div>
      </div>
      <p className="text-muted-foreground text-sm">{formatDay(entry.date)}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="sr-only"><tr><th scope="col">Account</th><th scope="col">Debit</th><th scope="col">Credit</th></tr></thead>
          <tbody>
            {entry.lines.map((l, i) => (
              <tr key={i}>
                <td className="py-1">{l.accountCode} {l.accountName}</td>
                <td className={AMOUNT}>{show(l.debit)}</td>
                <td className={AMOUNT}>{show(l.credit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {entry.sourceType === "manual" && !entry.reversed && can("journal_entry.create") && (
        <Disclosure label="Reverse this entry">
          <p className="text-sm">A posted entry is never changed. This adds an opposite entry after someone else approves it.</p>
          <SaveForm
            schema={reversalInputSchema}
            submitLabel="Send for approval"
            done="Sent for approval."
            fields={[{ name: "date", label: "Date", type: "date", value: todayIn(organization.timezone) }, { name: "reason", label: "Reason" }]}
            onSubmit={(values) => callApi("POST", `${base}/entries/${entry.id}/reverse`, createdSchema, values)}
          />
        </Disclosure>
      )}
    </li>
  );
}

type Line = { accountId: string; debit: string; credit: string };
const EMPTY: Line = { accountId: "", debit: "", credit: "" };
const sum = (lines: Line[], side: "debit" | "credit") => lines.reduce((total, l) => total + BigInt(parseTaka(l[side]) ?? "0"), 0n);

function EntryForm({ accounts, base }: { accounts: Account[]; base: string }) {
  const { organization, can } = useOrganization();
  const funds = useOrgQuery("/funds", z.array(fundSchema), can("fund.read"));
  const [poolId, setPoolId] = useState("");
  const [lines, setLines] = useState<Line[]>([EMPTY, EMPTY]);
  const change = (index: number, values: Partial<Line>) => setLines(lines.map((l, i) => (i === index ? { ...l, ...values } : l)));
  const [debit, credit] = [sum(lines, "debit"), sum(lines, "credit")];
  const schema = z.object({ date: z.string().min(1, "Choose a date."), description: z.string().trim().min(3, "Describe the entry.") });
  const send = async (values: z.infer<typeof schema>) => {
    // Text that is not an amount is sent as it is, so the API refuses it instead of it being dropped here.
    const amount = (text: string) => (text.trim() === "" ? null : (parseTaka(text) ?? text));
    await callApi("POST", `${base}/entries`, createdSchema, { ...values, lines: lines.map((l) => ({ accountId: l.accountId, poolId: poolId || null, debit: amount(l.debit), credit: amount(l.credit) })) });
    setLines([EMPTY, EMPTY]);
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
      {lines.map((line, i) => (
        <fieldset key={i} className="flex flex-wrap items-end gap-3 text-sm">
          <legend className="font-medium">Line {i + 1}</legend>
          <label className="grid gap-1">
            Account
            <select className={BOX} value={line.accountId} onChange={(e) => change(i, { accountId: e.target.value })}>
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
      <button type="button" className="text-sm underline underline-offset-4" onClick={() => setLines([...lines, EMPTY])}>Add a line</button>
      <p role="status" className="text-sm">
        Debits {formatTaka(debit.toString())}, credits {formatTaka(credit.toString())}. {debit === credit ? "" : "These must be equal."}
      </p>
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

function Periods({ base }: { base: string }) {
  const { can } = useOrganization();
  const periods = useOrgQuery("/accounting/periods", z.array(periodSchema));
  return (
    <Section title="Periods">
      <Loaded query={periods}>
        {(list) => (
          <ul className="divide-y">
            {list.map((p) => (
              <li key={p.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{formatDay(p.startDate)} to {formatDay(p.endDate)}</span>
                  <Badge variant={p.status === "open" ? "secondary" : "outline"}>{p.status === "open" ? "Open" : "Closed"}</Badge>
                </div>
                {can("period.close") &&
                  (p.status === "open" ? (
                    <ActionButton label="Close" confirm="Nothing more can be dated in this period. Reopening it needs someone else's approval. Close it?" run={() => callApi("POST", `${base}/periods/${p.id}/close`, doneSchema)} />
                  ) : (
                    <Disclosure label="Ask to reopen">
                      <SaveForm schema={reasonSchema} submitLabel="Send for approval" done="Sent for approval." fields={[{ name: "reason", label: "Reason" }]} onSubmit={(values) => callApi("POST", `${base}/periods/${p.id}/reopen`, createdSchema, values)} />
                    </Disclosure>
                  ))}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {can("period.close") && (
        <Disclosure label="Add a period">
          <PeriodForm path={`${base}/periods`} submitLabel="Add" done="Added." />
        </Disclosure>
      )}
    </Section>
  );
}

function Accounts({ accounts, base }: { accounts: Account[]; base: string }) {
  const { can } = useOrganization();
  return (
    <Section title="Accounts">
      <ul className="divide-y text-sm">
        {accounts.map((a) => (
          <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2">
            <span>{a.code} {a.name}</span>
            <span className="text-muted-foreground">{TYPES[a.type]}{a.control && ", updated automatically"}</span>
          </li>
        ))}
      </ul>
      {can("journal_entry.create") && (
        <Disclosure label="Add an account">
          <p className="text-sm">An account can&apos;t be changed or removed later.</p>
          <SaveForm
            schema={accountInputSchema}
            submitLabel="Add"
            done="Added."
            fields={[{ name: "code", label: "Code", numeric: true }, { name: "name", label: "Name" }, { name: "type", label: "Type", options: Object.entries(TYPES).map(([value, label]) => ({ value, label })) }]}
            onSubmit={(values) => callApi("POST", `${base}/accounts`, createdSchema, values)}
          />
        </Disclosure>
      )}
    </Section>
  );
}
