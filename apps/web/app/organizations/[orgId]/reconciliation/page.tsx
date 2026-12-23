"use client";

import { accountSchema, doneSchema, parseBankCsv, reconciliationSchema } from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Disclosure, Loaded, Section } from "@/components/app-ui";
import { BOX, Facts, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { ApiFailure, callApi } from "@/lib/api";
import { formatDay } from "@/lib/dates";

export default function Page() {
  const accounts = useOrgQuery("/accounting/accounts", z.array(accountSchema));
  const [picked, setPicked] = useState("");
  return (
    <Loaded query={accounts} empty="Set up accounting first.">
      {(all) => {
        const list = all.filter((a) => a.type === "asset" && !a.control);
        const accountId = picked || (list.find((a) => a.code === "1010") ?? list[0])?.id;
        return (
          <>
            <label className="flex flex-wrap items-center gap-2 text-sm">
              Account
              <select className={BOX} value={accountId} onChange={(e) => setPicked(e.target.value)}>
                {list.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
              </select>
            </label>
            {accountId && <Account key={accountId} id={accountId} />}
          </>
        );
      }}
    </Loaded>
  );
}

function Account({ id }: { id: string }) {
  const { organization } = useOrganization();
  const path = `/organizations/${organization.id}/accounting/reconciliation`;
  const data = useOrgQuery(`/accounting/reconciliation/${id}`, reconciliationSchema);
  return (
    <>
      <Import accountId={id} path={path} />
      <Loaded query={data}>
        {({ statement, ledger, statementBalance, ledgerBalance }) => {
          const open = statement.filter((s) => s.entryNo === null);
          const matched = statement.filter((s) => s.entryNo !== null);
          return (
            <>
              <Section title="Compare">
                <Facts items={[["Bank lines add up to", taka(statementBalance)], ["Ledger balance", taka(ledgerBalance)], ["Difference", taka((BigInt(statementBalance) - BigInt(ledgerBalance)).toString())]]} />
              </Section>
              <Section title="Bank lines to match">
                {open.length === 0 && <p className="text-muted-foreground">Every bank line is matched.</p>}
                <ul className="divide-y">
                  {open.map((s) => (
                    <li key={s.id} className="space-y-2 py-3">
                      <p>{formatDay(s.postedOn)}, {s.description || "no description"}: <strong className="font-medium">{taka(s.amount)}</strong></p>
                      <Match candidates={ledger.filter((l) => l.amount === s.amount)} run={(entryId, lineNo) => callApi("POST", `${path}/match`, doneSchema, { statementLineId: s.id, entryId, lineNo })} />
                    </li>
                  ))}
                </ul>
              </Section>
              <Section title="In the ledger but not matched">
                {ledger.length === 0 && <p className="text-muted-foreground">Every ledger line is matched.</p>}
                <ul className="divide-y text-sm">
                  {ledger.map((l) => <li key={`${l.entryId}${l.lineNo}`} className="flex flex-wrap justify-between gap-2 py-2"><span>{l.entryNo}. {l.description}, {formatDay(l.date)}</span><span className="tabular-nums">{taka(l.amount)}</span></li>)}
                </ul>
              </Section>
              {matched.length > 0 && (
                <Disclosure label={`Matched lines (${matched.length})`}>
                  <ul className="divide-y text-sm">
                    {matched.map((s) => (
                      <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span>{formatDay(s.postedOn)}, {s.description}: {taka(s.amount)}, entry {s.entryNo}</span>
                        <ActionButton label="Undo" run={() => callApi("DELETE", `${path}/match/${s.id}`, doneSchema)} />
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

type Candidate = { entryId: string; lineNo: number; entryNo: number; description: string; date: string };
function Match({ candidates, run }: { candidates: Candidate[]; run: (entryId: string, lineNo: number) => Promise<unknown> }) {
  const [at, setAt] = useState(0);
  const chosen = candidates[at] ?? candidates[0];
  if (!chosen) return <p className="text-muted-foreground text-sm">No open ledger line has this amount. Record the payment first.</p>;
  return (
    <div className="flex flex-wrap items-start gap-3 text-sm">
      <select aria-label="Ledger line" className={`${BOX} max-w-full`} value={candidates.indexOf(chosen)} onChange={(e) => setAt(Number(e.target.value))}>
        {candidates.map((c, i) => <option key={`${c.entryId}${c.lineNo}`} value={i}>{c.entryNo}. {c.description}, {formatDay(c.date)}</option>)}
      </select>
      <ActionButton label="Match" run={() => run(chosen.entryId, chosen.lineNo)} />
    </div>
  );
}

function Import({ accountId, path }: { accountId: string; path: string }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const send = async () => {
    setResult("");
    const parsed = parseBankCsv(text);
    if ("error" in parsed) throw new ApiFailure("UNREADABLE", parsed.error);
    let added = 0;
    // The API takes 500 lines at a time. Sending the same file again adds nothing twice.
    for (let i = 0; i < parsed.lines.length; i += 500) {
      const reply = await callApi("POST", `${path}/import`, z.object({ added: z.number() }), { lines: parsed.lines.slice(i, i + 500).map((l) => ({ accountId, ...l })) });
      added += reply.added;
    }
    setText("");
    setResult(`${added} added. ${parsed.lines.length - added} were already here.`);
  };
  return (
    <Disclosure label="Add a bank statement">
      <p className="text-sm">Choose a CSV file with three columns: date (2026-01-31), description, amount. Money that left the account is negative, such as -5000.</p>
      <input type="file" accept=".csv,text/csv" aria-label="CSV file" className="text-sm" onChange={(e) => void e.target.files?.[0]?.text().then(setText)} />
      <label className="grid gap-1 text-sm">
        Or paste the lines
        <textarea rows={5} className="bg-background rounded-md border p-2 font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {result && <p role="status">{result}</p>}
      <ActionButton label="Add these lines" run={send} />
    </Disclosure>
  );
}
