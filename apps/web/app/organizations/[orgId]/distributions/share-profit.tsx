"use client";

import { createdSchema, distributionLimitsSchema, fundDetailsSchema, holdingsSchema, parseTaka } from "@cop/contracts";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { Failure, Loading, useSave } from "@/components/app-ui";
import { chosen, percent, Table, taka, takaText, toPoisha, useAmounts, usePeople } from "@/components/finance";
import { notify } from "@/components/notice";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { useClosePanel } from "@/components/panel";
import { SimpleForm } from "@/components/simple-form";
import { split, withheld } from "@/components/split";
import { Button } from "@/components/ui/button";
import { ApiFailure, callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

export const useLimits = () => useOrgQuery("/distributions/limits", distributionLimitsSchema);
type Limits = z.infer<typeof distributionLimitsSchema>;
type Line = { shareholderId: string; amount: string };

const form = z.object({
  target: chosen("Choose where the profit comes from."), declared: takaText, payOn: chosen("Choose a date."),
  withholding: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter a percentage, such as 0 or 7.5."), reason: z.string().trim().min(3, "Give a reason."),
});
type Values = z.infer<typeof form>;
/** "7.5" becomes 750, without decimals in between. */
const basisPoints = (text: string) => Number(parseTaka(text) ?? "0");

/** First the terms, then what each person would get, and only then the request. */
export function ShareProfit({ limits }: { limits: Limits }) {
  const { organization } = useOrganization();
  const { inputs, lines, wrong, total } = useAmounts(usePeople());
  const [byHand, setByHand] = useState(false);
  const [terms, setTerms] = useState<Values>();
  const [checking, setChecking] = useState(false);
  if (terms && checking) return <Check terms={terms} limits={limits} manual={byHand ? lines : null} onBack={() => setChecking(false)} />;
  return (
    <>
      <p className="text-sm">It is split by units or shares unless you enter amounts yourself. Units can&apos;t be bought or withdrawn from the fund until it is decided.</p>
      <Table head={["Where", "Profit that can be shared now"]} rows={limits.map((l) => [l.name, taka(l.distributable)])} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={byHand} onChange={(e) => setByHand(e.target.checked)} />
        Enter each person&apos;s amount myself
      </label>
      {byHand && (
        <div className="bg-background space-y-3 rounded-lg border p-4">
          {inputs}
          <p role="status" className="text-sm">{wrong ? `The amount for ${wrong} can't be read.` : `These add up to ${taka(total)}. That must equal the total below.`}</p>
        </div>
      )}
      <SimpleForm
        schema={form}
        submitLabel="See each person's part"
        fields={[
          { name: "target", label: "From", options: limits.map((l) => ({ value: `${l.targetType}:${l.targetId}`, label: l.name })), ...(terms && { value: terms.target }) },
          { name: "declared", label: "Total to share (BDT)", ...(terms && { value: terms.declared }) },
          { name: "withholding", label: "Tax to withhold (%)", value: terms?.withholding ?? "0", hint: "Ask your accountant which rate applies." },
          { name: "payOn", label: "Pay on", type: "date", value: terms?.payOn ?? todayIn(organization.timezone) },
          { name: "reason", label: "Reason", ...(terms && { value: terms.reason }) },
        ]}
        onSubmit={(values) => {
          if (byHand && wrong) return Promise.reject(new ApiFailure("UNREADABLE", `The amount for ${wrong} can't be read.`));
          if (byHand && total !== toPoisha(values.declared)) return Promise.reject(new ApiFailure("NOT_EQUAL", `The amounts add up to ${taka(total)}, and the total is ${taka(toPoisha(values.declared))}. They must be equal.`));
          setTerms(values);
          setChecking(true);
          return Promise.resolve();
        }}
      />
    </>
  );
}

/** Who holds what now, or null when this person may not see everyone. Then no part can be worked out here. */
function useHolders(targetType: string, targetId: string) {
  const { organization, can } = useOrganization();
  const pool = targetType === "pool";
  const fund = useOrgQuery(`/funds/${targetId}`, fundDetailsSchema, pool);
  const shares = useOrgQuery(`/ownership/classes/${targetId}/holdings?date=${todayIn(organization.timezone)}`, holdingsSchema, !pool && can("ownership.read"));
  const list = pool ? fund.data?.holders.map((h) => ({ id: h.shareholderId, name: h.legalName, quantity: BigInt(h.units) })) : shares.data?.holders.map((h) => ({ id: h.shareholderId, name: h.legalName, quantity: BigInt(h.shares) }));
  const whole = BigInt((pool ? fund.data?.totalUnits : shares.data?.totalShares) ?? "0");
  const complete = list !== undefined && whole > 0n && list.reduce((sum, h) => sum + h.quantity, 0n) === whole;
  return { loading: fund.isLoading || shares.isLoading, holders: complete ? list : null };
}

function Check({ terms, limits, manual, onBack }: { terms: Values; limits: Limits; manual: Line[] | null; onBack: () => void }) {
  const { organization } = useOrganization();
  const save = useSave();
  const close = useClosePanel();
  const people = usePeople();
  const [targetType = "", targetId = ""] = terms.target.split(":");
  const { loading, holders } = useHolders(targetType, targetId);
  const from = limits.find((l) => l.targetId === targetId);
  const declared = toPoisha(terms.declared);
  const bp = basisPoints(terms.withholding);
  const send = useMutation({
    mutationFn: () =>
      save(() => {
        const { payOn, reason } = terms;
        return callApi("POST", `/organizations/${organization.id}/distributions`, createdSchema, { payOn, reason, targetType, targetId, declared, withholdingBp: bp, manualLines: manual });
      }),
    onSuccess: () => {
      close();
      notify("Sent for approval.");
    },
  });
  const parts = manual ? new Map(manual.map((l) => [l.shareholderId, BigInt(l.amount)])) : holders && split(BigInt(declared), holders);
  const nameOf = (id: string) => (holders?.find((h) => h.id === id)?.name ?? people.find((p) => p.value === id)?.label) ?? "";
  const rows = [...(parts ?? [])].filter(([, gross]) => gross > 0n).map(([id, gross]) => ({ id, name: nameOf(id), gross, tax: withheld(gross, bp) })).sort((a, b) => (b.gross > a.gross ? 1 : -1));
  const total = (key: "gross" | "tax") => rows.reduce((sum, r) => sum + r[key], 0n);
  const money = (value: bigint) => taka(value.toString());
  return (
    <>
      <div>
        <p className="text-muted-foreground text-sm">Share from {from?.name}, paid {formatDay(terms.payOn)}</p>
        <p className="text-3xl font-semibold tracking-tight break-words">{taka(declared)}</p>
      </div>
      {from && BigInt(declared) > BigInt(from.distributable) && <p role="alert" className="text-destructive text-sm">Only {taka(from.distributable)} can be shared now, so this will be refused.</p>}
      {loading ? (
        <Loading />
      ) : rows.length > 0 ? (
        <>
          <Table
            head={["Shareholder", "Part", "Share", "Withheld tax", "To receive"]}
            keys={rows.map((r) => r.id)}
            rows={rows.map((r) => [r.name, percent(r.gross, declared), money(r.gross), money(r.tax), money(r.gross - r.tax)])}
            foot={["Together", "", money(total("gross")), money(total("tax")), money(total("gross") - total("tax"))]}
          />
          <p className="text-muted-foreground text-sm">This is a preview{manual ? "" : ", from what people hold now"}. The server works out the exact amounts when you send it.</p>
        </>
      ) : (
        <p className="text-muted-foreground text-sm">The parts can&apos;t be shown before you send this, because nobody holds anything here yet or you may not see everyone&apos;s holding. The server works them out, and they show on this page while the request waits.</p>
      )}
      <Failure error={send.error} />
      <div className="flex flex-wrap gap-3">
        <Button type="button" disabled={send.isPending} onClick={() => send.mutate()}>{send.isPending ? "Please wait…" : "Send for approval"}</Button>
        <Button type="button" variant="outline" disabled={send.isPending} onClick={onBack}>Change something</Button>
      </div>
    </>
  );
}
