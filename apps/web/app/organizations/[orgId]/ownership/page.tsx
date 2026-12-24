"use client";

import { createdSchema, holdingsSchema, shareChangeSchema, shareClassInputSchema, shareClassSchema, shareHistorySchema, shareholderSchema, type ShareClass } from "@cop/contracts";
import { ArrowLeftRight, History, Plus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { Empty, Loaded, SaveForm } from "@/components/app-ui";
import { Meter, PartBars } from "@/components/figures";
import { BOX, percent, Table } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

const KINDS = { issue: "Issue new shares", transfer: "Transfer", cancel: "Cancel" } as const;
const PAST = { issue: "Issued", transfer: "Transferred", cancel: "Cancelled" } as const;
const count = (shares: string) => new Intl.NumberFormat("en-IN").format(BigInt(shares));

export default function Page() {
  const { organization, can } = useOrganization();
  const classes = useOrgQuery("/ownership/classes", z.array(shareClassSchema));
  const base = `/organizations/${organization.id}/ownership`;
  const change = can("ownership.create") && can("shareholder.read") && (classes.data?.length ?? 0) > 0;
  return (
    <>
      {can("ownership.create") && (
        <div className="flex flex-wrap gap-2">
          {change && classes.data && <PanelButton label="Change ownership" title="Issue, transfer or cancel shares" icon={ArrowLeftRight} variant="default" size="default"><Change classes={classes.data} base={base} /></PanelButton>}
          <PanelButton label="Add a share class" icon={Plus} variant={change ? "outline" : "default"} size="default">
            <p className="text-sm">A share class can&apos;t be changed later. Shares here are ownership of the organization, separate from any investment.</p>
            <SaveForm
              schema={shareClassInputSchema}
              submitLabel="Add"
              done="Added."
              fields={[{ name: "name", label: "Name" }, { name: "authorizedShares", label: "Most shares that may be issued", numeric: true }]}
              onSubmit={(values) => callApi("POST", `${base}/classes`, createdSchema, values)}
            />
          </PanelButton>
        </div>
      )}
      <Loaded query={classes} empty="No share classes yet. Many groups need none: units in a fund are enough. Add one if the organization itself is owned in shares.">
        {(list) => list.map((c) => <Class key={c.id} shareClass={c} />)}
      </Loaded>
    </>
  );
}

function Class({ shareClass }: { shareClass: ShareClass }) {
  const { organization } = useOrganization();
  const [date, setDate] = useState(() => todayIn(organization.timezone));
  const [extra, setExtra] = useState("");
  const holdings = useOrgQuery(`/ownership/classes/${shareClass.id}/holdings?date=${date}`, holdingsSchema, date !== "");
  const added = /^\d{1,15}$/.test(extra) ? BigInt(extra) : 0n;
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>{shareClass.name}</h2></CardTitle>
        <CardDescription>{count(shareClass.issuedShares)} of {count(shareClass.authorizedShares)} shares issued</CardDescription>
        <CardAction><PanelButton label="History" about={shareClass.name} title={`History of ${shareClass.name}`} icon={History}><Changes classId={shareClass.id} /></PanelButton></CardAction>
      </CardHeader>
      <CardContent className="space-y-6">
        <Meter part={shareClass.issuedShares} whole={shareClass.authorizedShares} />
        <div className="flex flex-wrap items-end gap-4 text-sm print:hidden">
          <label className="grid gap-1">
            Holdings on
            <input type="date" className={BOX} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="grid gap-1">
            If this many new shares were issued to others
            <input inputMode="numeric" className={`${BOX} w-40`} value={extra} onChange={(e) => setExtra(e.target.value)} />
          </label>
        </div>
        {date !== "" && (
          <Loaded query={holdings}>
            {({ holders, totalShares }) =>
              holders.length === 0 ? (
                <Empty>Nobody holds these shares on {formatDay(date)}, or you may not see who does.</Empty>
              ) : (
                <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[2fr_3fr]">
                  <figure className="space-y-4">
                    <figcaption className="font-semibold">Part of each shareholder</figcaption>
                    <PartBars whole={totalShares} rows={holders.slice(0, 10).map((h) => ({ id: h.shareholderId, name: h.legalName, amount: h.shares, text: percent(h.shares, totalShares) }))} />
                    {holders.length > 10 && <p className="text-muted-foreground text-sm">The 10 largest. The table lists all {holders.length}.</p>}
                  </figure>
                  <Table
                    head={["Shareholder", "Shares", "Part", ...(added > 0n ? ["After"] : [])]}
                    keys={holders.map((h) => h.shareholderId)}
                    rows={holders.map((h) => [h.legalName, count(h.shares), percent(h.shares, totalShares), ...(added > 0n ? [percent(h.shares, BigInt(totalShares) + added)] : [])])}
                    foot={["All shares", count(totalShares), "100.00%", ...(added > 0n ? [""] : [])]}
                  />
                </div>
              )
            }
          </Loaded>
        )}
      </CardContent>
    </Card>
  );
}

function Changes({ classId }: { classId: string }) {
  const history = useOrgQuery(`/ownership/classes/${classId}/history`, shareHistorySchema);
  return (
    <Loaded query={history} empty="No changes yet.">
      {(list) => (
        <ul className="divide-y text-sm">
          {list.map((t) => (
            <li key={t.id} className="flex flex-wrap justify-between gap-2 py-2.5">
              <span>{formatDay(t.effectiveDate)}: {PAST[t.kind]}, {t.legalName}</span>
              <span className="font-medium tabular-nums">{t.shares.startsWith("-") ? "" : "+"}{count(t.shares)}</span>
            </li>
          ))}
        </ul>
      )}
    </Loaded>
  );
}

const changeForm = z.object({
  kind: z.enum(["issue", "transfer", "cancel"]), shareClassId: z.string(), shareholderId: z.string().min(1, "Choose a shareholder."), toShareholderId: z.string(),
  shares: shareChangeSchema.shape.shares, effectiveDate: shareChangeSchema.shape.effectiveDate, reason: shareChangeSchema.shape.reason,
});

function Change({ classes, base }: { classes: ShareClass[]; base: string }) {
  const { organization } = useOrganization();
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema));
  const people = (shareholders.data ?? []).filter((s) => s.status === "active").map((s) => ({ value: s.id, label: s.legalName }));
  return (
    <>
      <p className="text-sm">Someone who is not part of the change must approve it.</p>
      <SaveForm
        schema={changeForm}
        submitLabel="Send for approval"
        done="Sent for approval."
        fields={[
          { name: "kind", label: "Change", options: Object.entries(KINDS).map(([value, label]) => ({ value, label })) },
          { name: "shareClassId", label: "Share class", options: classes.map((c) => ({ value: c.id, label: c.name })) },
          { name: "shareholderId", label: "Shareholder", options: [{ value: "", label: "Choose…" }, ...people] },
          { name: "toShareholderId", label: "Receiver", hint: "For a transfer only.", options: [{ value: "", label: "None" }, ...people] },
          { name: "shares", label: "Number of shares", numeric: true },
          { name: "effectiveDate", label: "From", type: "date", value: todayIn(organization.timezone) },
          { name: "reason", label: "Reason" },
        ]}
        onSubmit={(values) => callApi("POST", `${base}/changes`, createdSchema, { ...values, toShareholderId: values.toShareholderId || null })}
      />
    </>
  );
}
