"use client";

import { createdSchema, formatTaka, parseTaka, parseUnits, PAYMENT_METHODS, shareholderSchema } from "@cop/contracts";
import { useState, type ReactNode } from "react";
import type { FieldValues } from "react-hook-form";
import { z } from "zod";
import { SaveForm } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton, type PanelButtonProps } from "@/components/panel";
import type { SimpleFormProps } from "@/components/simple-form";
import { callApi } from "@/lib/api";

export { Facts, Table } from "@/components/ui/data";

export const BOX = "bg-card h-9 rounded-md border px-2.5 aria-invalid:border-destructive";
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
  manual: "By hand", opening_balance: "Opening balances", reversal: "Reversal", contribution: "Contributions", unit_issue: "Units issued", unit_transfer: "Units transferred", withdrawal: "Withdrawals", capital_return: "Capital returned",
  distribution: "Profit distributed", payout: "Paid to shareholders", expense: "Expenses", investment_funding: "Money invested", investment_income: "Investment income", investment_sale: "Investments sold", investment_valuation: "Valuations",
  club_money: "Club money", club_money_reversal: "Club money reversed",
};

export const Choose = { value: "", label: "Choose…" };
export function usePeople() {
  const { can } = useOrganization();
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema), can("shareholder.read"));
  return (shareholders.data ?? []).filter((s) => s.status === "active").map((s) => ({ value: s.id, label: s.legalName }));
}

type AskProps<T extends FieldValues> = Omit<SimpleFormProps<T>, "onSubmit" | "submitLabel"> & { note?: ReactNode; path: string; toBody: (values: T) => unknown };

/** A form for something that someone else must approve. */
export function AskForm<T extends FieldValues>({ note, path, toBody, ...form }: AskProps<T>) {
  const { organization } = useOrganization();
  return (
    <>
      {note && <p className="text-sm">{note}</p>}
      <SaveForm<T> {...form} submitLabel="Send for approval" done="Sent for approval." onSubmit={(values) => callApi("POST", `/organizations/${organization.id}${path}`, createdSchema, toBody(values))} />
    </>
  );
}

/** The same form, behind a button. */
export function Ask<T extends FieldValues>({ label, about, title, icon, variant, size, ...form }: AskProps<T> & Omit<PanelButtonProps, "wide" | "className">) {
  return <PanelButton label={label} about={about} title={title} icon={icon} variant={variant} size={size}><AskForm<T> {...form} /></PanelButton>;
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
