"use client";

import { createdSchema, holdingsSchema, shareChangeSchema, shareClassInputSchema, shareClassSchema, shareHistorySchema, shareholderSchema, type ShareClass } from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { Disclosure, Loaded, SaveForm, Section } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

const BOX = "bg-background h-9 rounded-md border px-2";
const CELL = "py-2 pl-4 text-right tabular-nums whitespace-nowrap";
const KINDS = { issue: "Issue new shares", transfer: "Transfer", cancel: "Cancel" } as const;
const PAST = { issue: "Issued", transfer: "Transferred", cancel: "Cancelled" } as const;
const count = (shares: string) => new Intl.NumberFormat("en-IN").format(BigInt(shares));
/** Exact to two decimals, cut and not rounded, so shares never add up to more than 100%. */
function percent(part: string, whole: bigint) {
  const hundredths = whole === 0n ? 0n : (BigInt(part) * 10_000n) / whole;
  return `${hundredths / 100n}.${String(hundredths % 100n).padStart(2, "0")}%`;
}

export default function Page() {
  const { organization, can } = useOrganization();
  const classes = useOrgQuery("/ownership/classes", z.array(shareClassSchema));
  const base = `/organizations/${organization.id}/ownership`;
  return (
    <>
      <Loaded query={classes}>
        {(list) => (
          <>
            {list.length === 0 && <Section title="Shares"><p className="text-muted-foreground">No share classes yet.</p></Section>}
            {list.map((c) => <Class key={c.id} shareClass={c} />)}
            {list.length > 0 && can("ownership.create") && can("shareholder.read") && <Change classes={list} base={base} />}
          </>
        )}
      </Loaded>
      {can("ownership.create") && (
        <Disclosure label="Add a share class">
          <p className="text-sm">A share class can&apos;t be changed later. Shares here are ownership of the organization, separate from any investment.</p>
          <SaveForm
            schema={shareClassInputSchema}
            submitLabel="Add"
            done="Added."
            fields={[{ name: "name", label: "Name" }, { name: "authorizedShares", label: "Most shares that may be issued", numeric: true }]}
            onSubmit={(values) => callApi("POST", `${base}/classes`, createdSchema, values)}
          />
        </Disclosure>
      )}
    </>
  );
}

function Class({ shareClass }: { shareClass: ShareClass }) {
  const { organization } = useOrganization();
  const [date, setDate] = useState(() => todayIn(organization.timezone));
  const [extra, setExtra] = useState("");
  const path = `/ownership/classes/${shareClass.id}`;
  const holdings = useOrgQuery(`${path}/holdings?date=${date}`, holdingsSchema, date !== "");
  const history = useOrgQuery(`${path}/history`, shareHistorySchema);
  const added = /^\d{1,15}$/.test(extra) ? BigInt(extra) : 0n;
  return (
    <Section title={shareClass.name}>
      <p className="text-sm">{count(shareClass.issuedShares)} of {count(shareClass.authorizedShares)} shares issued.</p>
      <div className="flex flex-wrap items-end gap-4 text-sm">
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
              <p className="text-muted-foreground">Nothing to show on this date.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b">
                      <th scope="col" className="py-2 text-left font-medium">Shareholder</th>
                      <th scope="col" className={`${CELL} font-medium`}>Shares</th>
                      <th scope="col" className={`${CELL} font-medium`}>Part</th>
                      {added > 0n && <th scope="col" className={`${CELL} font-medium`}>After</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {holders.map((h) => (
                      <tr key={h.shareholderId} className="border-b">
                        <td className="py-2">{h.legalName}</td>
                        <td className={CELL}>{count(h.shares)}</td>
                        <td className={CELL}>{percent(h.shares, BigInt(totalShares))}</td>
                        {added > 0n && <td className={CELL}>{percent(h.shares, BigInt(totalShares) + added)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </Loaded>
      )}
      <Disclosure label="History">
        <Loaded query={history} empty="No changes yet.">
          {(list) => (
            <ul className="divide-y text-sm">
              {list.map((t) => (
                <li key={t.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{formatDay(t.effectiveDate)}: {PAST[t.kind]}, {t.legalName}</span>
                  <span className="tabular-nums">{t.shares.startsWith("-") ? "" : "+"}{count(t.shares)}</span>
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Disclosure>
    </Section>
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
    <Disclosure label="Issue, transfer or cancel shares">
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
    </Disclosure>
  );
}
