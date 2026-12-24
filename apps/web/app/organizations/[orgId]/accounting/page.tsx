"use client";

import { accountInputSchema, accountSchema, createdSchema, doneSchema, formatTaka, periodInputSchema, periodSchema, reasonSchema, trialBalanceSchema, type Account, type Period } from "@cop/contracts";
import { Plus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Loaded, SaveForm, Section } from "@/components/app-ui";
import { choices, Filters, matches, Pick, Search } from "@/components/filters";
import { BOX, Table } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Tabs } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";
import { Journal, show } from "./journal";

const TYPES: Record<Account["type"], string> = { asset: "Asset", liability: "Liability", equity: "Equity", income: "Income", expense: "Expense" };

export default function Page() {
  const { organization, can } = useOrganization();
  const accounts = useOrgQuery("/accounting/accounts", z.array(accountSchema));
  const base = `/organizations/${organization.id}/accounting`;
  return (
    <Loaded query={accounts}>
      {(list) =>
        list.length > 0 ? (
          <Tabs
            label="Accounting"
            tabs={[
              { value: "journal", label: "Journal", content: <Journal accounts={list} base={base} /> },
              { value: "accounts", label: "Accounts", content: <><TrialBalance /><Accounts accounts={list} base={base} /></> },
              { value: "periods", label: "Periods", content: <Periods base={base} /> },
            ]}
          />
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
      <label className="flex items-center gap-2 text-sm print:hidden">
        On
        <input type="date" className={BOX} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      {date !== "" && (
        <Loaded query={balance}>
          {(data) => {
            const used = data.accounts.filter((a) => a.debit !== "0" || a.credit !== "0");
            return <Table head={["Account", "Debit", "Credit"]} keys={used.map((a) => a.id)} rows={used.map((a) => [`${a.code} ${a.name}`, show(a.debit), show(a.credit)])} foot={["Total", formatTaka(data.totalDebit), formatTaka(data.totalCredit)]} />;
          }}
        </Loaded>
      )}
    </Section>
  );
}

function Accounts({ accounts, base }: { accounts: Account[]; base: string }) {
  const { can } = useOrganization();
  const [text, setText] = useState("");
  const [type, setType] = useState("");
  const list = accounts.filter((a) => (!type || a.type === type) && matches(`${a.code} ${a.name}`, text));
  return (
    <Section title="All accounts">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Filters>
          <Search label="Find an account" value={text} onChange={setText} />
          <Pick label="Type" value={type} onChange={setType} options={choices("Every type", accounts.map((a) => ({ value: a.type, label: TYPES[a.type] })))} />
        </Filters>
        {can("journal_entry.create") && (
          <PanelButton label="Add an account" icon={Plus} size="default">
            <p className="text-sm">An account can&apos;t be changed or removed later.</p>
            <SaveForm
              schema={accountInputSchema}
              submitLabel="Add"
              done="Added."
              fields={[{ name: "code", label: "Code", numeric: true }, { name: "name", label: "Name" }, { name: "type", label: "Type", options: Object.entries(TYPES).map(([value, label]) => ({ value, label })) }]}
              onSubmit={(values) => callApi("POST", `${base}/accounts`, createdSchema, values)}
            />
          </PanelButton>
        )}
      </div>
      {list.length === 0 ? <p role="status" className="text-muted-foreground">No account matches.</p> : <Table text head={["Account", "Type", "Moved by"]} keys={list.map((a) => a.id)} rows={list.map((a) => [`${a.code} ${a.name}`, TYPES[a.type], a.control ? "Updated automatically" : "By hand too"])} />}
    </Section>
  );
}

function Periods({ base }: { base: string }) {
  const { can } = useOrganization();
  const periods = useOrgQuery("/accounting/periods", z.array(periodSchema));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-muted-foreground max-w-prose flex-1 basis-60 text-sm">Every entry is dated in an open period. Close a period when its books are checked, so nothing in it changes any more.</p>
        {can("period.close") && <PanelButton label="Add a period" icon={Plus} variant="default" size="default"><PeriodForm path={`${base}/periods`} submitLabel="Add" done="Added." /></PanelButton>}
      </div>
      <Loaded query={periods} empty="No periods yet.">
        {(list) => (
          <Card>
            <CardContent>
              <ul className="divide-y">{list.map((p) => <PeriodRow key={p.id} period={p} base={base} />)}</ul>
            </CardContent>
          </Card>
        )}
      </Loaded>
    </>
  );
}

function PeriodRow({ period: p, base }: { period: Period; base: string }) {
  const { can } = useOrganization();
  const name = `${formatDay(p.startDate)} to ${formatDay(p.endDate)}`;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium">{name}</span>
        <Badge variant={p.status === "open" ? "success" : "outline"}>{p.status === "open" ? "Open" : "Closed"}</Badge>
      </div>
      {can("period.close") &&
        (p.status === "open" ? (
          <ActionButton label="Close" about={name} confirm="Nothing more can be dated in this period. Reopening it needs someone else's approval. Close it?" run={() => callApi("POST", `${base}/periods/${p.id}/close`, doneSchema)} />
        ) : (
          <PanelButton label="Ask to reopen" about={name}>
            <SaveForm schema={reasonSchema} submitLabel="Send for approval" done="Sent for approval." fields={[{ name: "reason", label: "Reason" }]} onSubmit={(values) => callApi("POST", `${base}/periods/${p.id}/reopen`, createdSchema, values)} />
          </PanelButton>
        ))}
    </li>
  );
}
