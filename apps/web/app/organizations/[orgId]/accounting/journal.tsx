"use client";

import { createdSchema, entrySchema, formatTaka, reversalInputSchema, type Account, type Entry } from "@cop/contracts";
import { Plus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { Loaded, SaveForm } from "@/components/app-ui";
import { add } from "@/components/figures";
import { Filters, Pick } from "@/components/filters";
import { SOURCES, Table } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";
import { EntryForm } from "./entry-form";
import { OpeningBalances } from "./opening";
import { UploadEntries } from "./upload";

/** An empty cell is easier to read than a zero. */
export const show = (poisha: string) => (poisha === "0" ? "" : formatTaka(poisha));
const PAGE = 50;

export function Journal({ accounts, base }: { accounts: Account[]; base: string }) {
  const { can } = useOrganization();
  const [accountId, setAccountId] = useState("");
  const [before, setBefore] = useState<number | null>(null);
  const entries = useOrgQuery(`/accounting/entries?${new URLSearchParams({ ...(accountId && { accountId }), ...(before && { before: String(before) }) }).toString()}`, z.array(entrySchema));
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Filters>
          <Pick
            label="Account"
            value={accountId}
            options={[{ value: "", label: "Every account" }, ...accounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))]}
            onChange={(value) => {
              setAccountId(value);
              setBefore(null);
            }}
          />
        </Filters>
        {can("journal_entry.create") && (
          <div className="flex flex-wrap gap-2">
            <OpeningBalances accounts={accounts} />
            <UploadEntries accounts={accounts} />
            <PanelButton label="Add an entry" title="Add an entry by hand" icon={Plus} variant="default" size="default" wide>
              <EntryForm accounts={accounts.filter((a) => !a.control)} base={base} />
            </PanelButton>
          </div>
        )}
      </div>
      <Loaded query={entries} empty={accountId ? "No entries for this account." : "No entries yet. Payments and investments add theirs by themselves once they are approved."}>
        {(list) => (
          <>
            <Card>
              <CardContent><ul className="divide-y">{list.map((e) => <EntryRow key={e.id} entry={e} base={base} />)}</ul></CardContent>
            </Card>
            <div className="flex gap-2">
              {before !== null && <Button size="sm" variant="outline" onClick={() => setBefore(null)}>Newest</Button>}
              {list.length === PAGE && <Button size="sm" variant="outline" onClick={() => setBefore(list.at(-1)?.entryNo ?? null)}>Older</Button>}
            </div>
          </>
        )}
      </Loaded>
    </>
  );
}

function EntryRow({ entry, base }: { entry: Entry; base: string }) {
  const { organization, can } = useOrganization();
  return (
    <li className="space-y-3 py-6 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold break-words">{entry.description}</h2>
          <p className="text-muted-foreground text-sm">Entry {entry.entryNo}, {formatDay(entry.date)}</p>
        </div>
        <div className="flex gap-2">
          {entry.reversed && <Badge variant="warning">Reversed</Badge>}
          <Badge variant="outline">{SOURCES[entry.sourceType] ?? entry.sourceType}</Badge>
        </div>
      </div>
      {/* Equal columns, so the amounts of all entries stand under each other. */}
      <div className="sm:[&_table]:table-fixed">
      <Table
        head={["Account", "Debit", "Credit"]}
        rows={entry.lines.map((l) => [`${l.accountCode} ${l.accountName}`, show(l.debit), show(l.credit)])}
        {...(entry.lines.length > 2 && { foot: ["Total", formatTaka(add(entry.lines.map((l) => l.debit)).toString()), formatTaka(add(entry.lines.map((l) => l.credit)).toString())] })}
      />
      </div>
      {["manual", "opening_balance"].includes(entry.sourceType) && !entry.reversed && can("journal_entry.create") && (
        <PanelButton label="Reverse" about={`entry ${entry.entryNo}`} title="Reverse this entry" variant="ghost">
          <p className="text-sm">A posted entry is never changed. This adds an opposite entry after someone else approves it.{entry.sourceType === "opening_balance" && " The units that came with it are taken back too. For a fund, this works only while nothing else has happened there."}</p>
          <SaveForm
            schema={reversalInputSchema}
            submitLabel="Send for approval"
            done="Sent for approval."
            fields={[{ name: "date", label: "Date", type: "date", value: todayIn(organization.timezone) }, { name: "reason", label: "Reason" }]}
            onSubmit={(values) => callApi("POST", `${base}/entries/${entry.id}/reverse`, createdSchema, values)}
          />
        </PanelButton>
      )}
    </li>
  );
}
