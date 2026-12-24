"use client";

import { accountSchema, doneSchema, reconciliationSchema } from "@cop/contracts";
import { Plus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Empty, Loaded, Section } from "@/components/app-ui";
import { add, Figures, Meter } from "@/components/figures";
import { Filters, matches, Pick, Search } from "@/components/filters";
import { BOX, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Tabs } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { callApi } from "@/lib/api";
import { formatDay } from "@/lib/dates";
import { Import } from "./import";

export default function Page() {
  const { organization } = useOrganization();
  const accounts = useOrgQuery("/accounting/accounts", z.array(accountSchema));
  const [picked, setPicked] = useState("");
  const path = `/organizations/${organization.id}/accounting/reconciliation`;
  return (
    <Loaded query={accounts} empty="Set up accounting first. It is under Accounting.">
      {(all) => {
        const list = all.filter((a) => a.type === "asset" && !a.control);
        const accountId = picked || (list.find((a) => a.code === "1010") ?? list[0])?.id;
        if (!accountId) return <Empty>There is no bank or cash account yet. Add one under Accounting, on the Accounts tab.</Empty>;
        return (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <Pick label="Account" value={accountId} options={list.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))} onChange={setPicked} />
              <PanelButton label="Add a bank statement" icon={Plus} variant="default" size="default"><Import accountId={accountId} path={path} /></PanelButton>
            </div>
            <Account key={accountId} id={accountId} path={path} />
          </>
        );
      }}
    </Loaded>
  );
}

type Reconciliation = z.infer<typeof reconciliationSchema>;

function Account({ id, path }: { id: string; path: string }) {
  const data = useOrgQuery(`/accounting/reconciliation/${id}`, reconciliationSchema);
  return (
    <Loaded query={data}>
      {(d) => {
        const open = d.statement.filter((s) => s.entryNo === null);
        const matched = d.statement.filter((s) => s.entryNo !== null);
        const difference = BigInt(d.statementBalance) - BigInt(d.ledgerBalance);
        return (
          <>
            <Card>
              <CardContent className="space-y-6">
                <Figures
                  items={[
                    { label: "Bank lines add up to", value: taka(d.statementBalance) },
                    { label: "Ledger balance", value: taka(d.ledgerBalance) },
                    { label: "Difference", value: taka(difference.toString()), note: difference === 0n ? "Both sides say the same." : "Unmatched lines usually explain it." },
                  ]}
                />
                {d.statement.length > 0 && (
                  <div className="space-y-1.5">
                    <Meter part={String(matched.length)} whole={String(d.statement.length)} />
                    <p className="text-muted-foreground text-sm">{matched.length} of {d.statement.length} bank lines are matched</p>
                  </div>
                )}
              </CardContent>
            </Card>
            <Tabs
              label="Bank matching"
              tabs={[
                { value: "open", label: "To match", count: open.length, content: <Open open={open} ledger={d.ledger} path={path} /> },
                { value: "matched", label: "Matched", content: <Matched list={matched} path={path} /> },
              ]}
            />
          </>
        );
      }}
    </Loaded>
  );
}

/** Bank lines on the left, ledger lines on the right. On a phone the bank lines come first. */
function Open({ open, ledger, path }: { open: Reconciliation["statement"]; ledger: Reconciliation["ledger"]; path: string }) {
  const [text, setText] = useState("");
  const bank = open.filter((s) => matches(`${s.description} ${formatDay(s.postedOn)} ${taka(s.amount)}`, text));
  const book = ledger.filter((l) => matches(`${l.entryNo} ${l.description} ${formatDay(l.date)} ${taka(l.amount)}`, text));
  // Lines that can be matched come first, on both sides.
  const [inBook, inBank] = [new Set(ledger.map((l) => l.amount)), new Set(open.map((s) => s.amount))];
  const first = <T extends { amount: string }>(list: T[], others: Set<string>) => [...list].sort((a, b) => Number(others.has(b.amount)) - Number(others.has(a.amount)));
  const total = (list: { amount: string }[]) => taka(add(list.map((x) => x.amount)).toString());
  return (
    <>
      {open.length + ledger.length > 5 && <Filters><Search label="Find by words, date or amount" value={text} onChange={setText} /></Filters>}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-2">
        <Section title="In the bank">
          {open.length === 0 ? <Empty>Every bank line is matched. Add a newer statement to go on.</Empty> : bank.length === 0 ? <p role="status" className="text-muted-foreground">No bank line matches the search.</p> : (
            <>
              <ul className="divide-y">
                {first(bank, inBook).map((s) => (
                  <li key={s.id} className="space-y-3 py-4 first:pt-0">
                    <Line title={s.description || "No description"} about={formatDay(s.postedOn)} amount={s.amount} />
                    <Match candidates={ledger.filter((l) => l.amount === s.amount)} about={`${s.description || "bank line"}, ${taka(s.amount)}`} run={(entryId, lineNo) => callApi("POST", `${path}/match`, doneSchema, { statementLineId: s.id, entryId, lineNo })} />
                  </li>
                ))}
              </ul>
              <p className="flex justify-between gap-4 border-t pt-4 text-sm font-semibold tabular-nums"><span>{bank.length} not matched</span><span>{total(bank)}</span></p>
            </>
          )}
        </Section>
        <Section title="In the ledger">
          {ledger.length === 0 ? <Empty>Every ledger line is matched.</Empty> : book.length === 0 ? <p role="status" className="text-muted-foreground">No ledger line matches the search.</p> : (
            <>
              <ul className="divide-y">
                {first(book, inBank).map((l) => (
                  <li key={`${l.entryId}${l.lineNo}`} className="space-y-2 py-4 first:pt-0">
                    <Line title={l.description} about={`Entry ${l.entryNo}, ${formatDay(l.date)}`} amount={l.amount} />
                    {inBank.has(l.amount) && <Badge variant="secondary">Same amount as a bank line</Badge>}
                  </li>
                ))}
              </ul>
              <p className="flex justify-between gap-4 border-t pt-4 text-sm font-semibold tabular-nums"><span>{book.length} not matched</span><span>{total(book)}</span></p>
            </>
          )}
        </Section>
      </div>
    </>
  );
}

const Line = ({ title, about, amount }: { title: string; about: string; amount: string }) => (
  <div className="flex items-start justify-between gap-4">
    <div className="min-w-0"><p className="font-medium break-words">{title}</p><p className="text-muted-foreground text-sm">{about}</p></div>
    <p className="font-semibold whitespace-nowrap tabular-nums">{taka(amount)}</p>
  </div>
);

function Matched({ list, path }: { list: Reconciliation["statement"]; path: string }) {
  if (list.length === 0) return <Empty>Nothing is matched yet. Bank lines move here when you match them with the ledger.</Empty>;
  return (
    <Card>
      <CardContent>
        <ul className="divide-y">
          {list.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-60"><Line title={s.description || "No description"} about={`${formatDay(s.postedOn)}, matched with entry ${s.entryNo ?? ""}`} amount={s.amount} /></div>
              <ActionButton label="Undo" about={`${s.description}, ${taka(s.amount)}`} run={() => callApi("DELETE", `${path}/match/${s.id}`, doneSchema)} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

type Candidate = { entryId: string; lineNo: number; entryNo: number; description: string; date: string };
function Match({ candidates, about, run }: { candidates: Candidate[]; about: string; run: (entryId: string, lineNo: number) => Promise<unknown> }) {
  const [at, setAt] = useState(0);
  const chosen = candidates[at] ?? candidates[0];
  if (!chosen) return <p className="text-muted-foreground text-sm">No open ledger line has this amount. Record the payment first.</p>;
  return (
    <div className="flex flex-wrap items-start gap-3 text-sm">
      <select aria-label={`Ledger line for ${about}`} className={`${BOX} max-w-full min-w-0 flex-1 basis-48`} value={candidates.indexOf(chosen)} onChange={(e) => setAt(Number(e.target.value))}>
        {candidates.map((c, i) => <option key={`${c.entryId}${c.lineNo}`} value={i}>{c.entryNo}. {c.description}, {formatDay(c.date)}</option>)}
      </select>
      <ActionButton label="Match" about={about} run={() => run(chosen.entryId, chosen.lineNo)} />
    </div>
  );
}
