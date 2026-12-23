"use client";

import { createdSchema, formatTaka, parseTaka, parseUnits, PAYMENT_METHODS, shareholderSchema } from "@cop/contracts";
import { useState, type ReactNode } from "react";
import type { FieldValues } from "react-hook-form";
import { z } from "zod";
import { Disclosure, SaveForm } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import type { SimpleFormProps } from "@/components/simple-form";
import { callApi } from "@/lib/api";

export const BOX = "bg-background h-9 rounded-md border px-2";
export const taka = (poisha: string) => (poisha.startsWith("-") ? `-৳${formatTaka(poisha.slice(1))}` : `৳${formatTaka(poisha)}`);
export const takaText = z.string().refine((text) => parseTaka(text) !== null, "Enter an amount, such as 5000 or 1,250.50.");
export const toPoisha = (text: string) => parseTaka(text) ?? text;
export const unitsText = z.string().refine((text) => parseUnits(text) !== null, "Enter a number of units, such as 10 or 12.5.");
export const toUnits = (text: string) => parseUnits(text) ?? text;
export const chosen = (message: string) => z.string().min(1, message);
/** Exact to two decimals, cut and not rounded, so parts never add up to more than 100%. */
export function percent(part: string | bigint, whole: string | bigint) {
  const hundredths = BigInt(whole) === 0n ? 0n : (BigInt(part) * 10_000n) / BigInt(whole);
  const size = hundredths < 0n ? -hundredths : hundredths;
  return `${hundredths < 0n ? "-" : ""}${size / 100n}.${String(size % 100n).padStart(2, "0")}%`;
}

const METHOD_NAMES: Record<(typeof PAYMENT_METHODS)[number], string> = { bank_transfer: "Bank transfer", cheque: "Cheque", cash: "Cash", other: "Other" };
export const METHODS = PAYMENT_METHODS.map((value) => ({ value, label: METHOD_NAMES[value] }));
export const methodName = (method: (typeof PAYMENT_METHODS)[number]) => METHOD_NAMES[method];
/** Where an entry or a cash movement came from. */
export const SOURCES: Record<string, string> = {
  manual: "By hand", reversal: "Reversal", contribution: "Contributions", unit_issue: "Units issued", unit_transfer: "Units transferred", withdrawal: "Withdrawals", capital_return: "Capital returned",
  distribution: "Profit distributed", payout: "Paid to shareholders", expense: "Expenses", investment_funding: "Money invested", investment_income: "Investment income", investment_sale: "Investments sold", investment_valuation: "Valuations",
};

export const Choose = { value: "", label: "Choose…" };
export function usePeople() {
  const { can } = useOrganization();
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema), can("shareholder.read"));
  return (shareholders.data ?? []).filter((s) => s.status === "active").map((s) => ({ value: s.id, label: s.legalName }));
}

/** The first column is text, the others are numbers. */
export function Table({ head, rows, foot }: { head: string[]; rows: ReactNode[][]; foot?: ReactNode[] }) {
  const cell = (i: number) => (i === 0 ? "py-2 text-left" : "py-2 pl-4 text-right tabular-nums whitespace-nowrap");
  return (
    <div className="overflow-x-auto" role="region" aria-label={`Table: ${head.join(", ")}`} tabIndex={0}>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b">{head.map((h, i) => <th key={h} scope="col" className={`${cell(i)} font-medium`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b last:border-0">{row.map((value, i) => <td key={i} className={cell(i)}>{value}</td>)}</tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr className="border-t font-medium">{foot.map((value, i) => <td key={i} className={cell(i)}>{value}</td>)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 md:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground text-sm">{label}</dt>
          <dd className="text-lg font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A form for something that someone else must approve. */
export function Ask<T extends FieldValues>({ label, note, path, toBody, ...form }: Omit<SimpleFormProps<T>, "onSubmit" | "submitLabel"> & { label: string; note?: ReactNode; path: string; toBody: (values: T) => unknown }) {
  const { organization } = useOrganization();
  return (
    <Disclosure label={label}>
      {note && <p className="text-sm">{note}</p>}
      <SaveForm<T> {...form} submitLabel="Send for approval" done="Sent for approval." onSubmit={(values) => callApi("POST", `/organizations/${organization.id}${path}`, createdSchema, toBody(values))} />
    </Disclosure>
  );
}

type People = { value: string; label: string }[];
/** One optional amount per person. `lines` holds the filled ones, and `wrong` names the first that can't be read. */
export function useAmounts(people: People) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const filled = people.filter((p) => amounts[p.value]?.trim());
  const wrong = filled.find((p) => parseTaka(amounts[p.value] ?? "") === null)?.label;
  const lines = filled.map((p) => ({ shareholderId: p.value, amount: toPoisha(amounts[p.value] ?? "") }));
  const total = wrong ? "0" : lines.reduce((sum, l) => sum + BigInt(l.amount), 0n).toString();
  const inputs = people.map((p) => (
    <label key={p.value} className="flex flex-wrap items-center justify-between gap-2 text-sm">
      {p.label}
      <input inputMode="decimal" aria-invalid={p.label === wrong} placeholder="BDT" className={`${BOX} w-40 text-right`} value={amounts[p.value] ?? ""} onChange={(e) => setAmounts({ ...amounts, [p.value]: e.target.value })} />
    </label>
  ));
  return { inputs, lines, wrong, total, clear: () => setAmounts({}) };
}
