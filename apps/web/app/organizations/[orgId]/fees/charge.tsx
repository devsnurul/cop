"use client";

import { chargedSchema, type FeePlan, type Person } from "@cop/contracts";
import { ReceiptText } from "lucide-react";
import { useState } from "react";
import { ActionButton, Loaded } from "@/components/app-ui";
import { useRegister } from "@/components/fees";
import { choices, matches, Search } from "@/components/filters";
import { BOX, taka } from "@/components/finance";
import { notify } from "@/components/notice";
import { useOrganization } from "@/components/organization";
import { PanelButton, useClosePanel } from "@/components/panel";
import { callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";
import { periodsFor } from "@/lib/fees";
import { usePlans } from "./plans";

const MOST = 500;
/** Rows drawn at once, so a register with thousands of people stays quick. */
const LISTED = 100;
const FIELD = "grid gap-1.5 text-sm font-medium";
const INPUT = `${BOX} h-10 w-full text-base font-normal`;

export const ChargeFee = () => <PanelButton label="Charge a fee" icon={ReceiptText} size="default"><Charge /></PanelButton>;

function Charge() {
  const plans = usePlans();
  const people = useRegister();
  return (
    <Loaded query={plans}>
      {(all) => {
        const active = all.filter((p) => p.active);
        if (active.length === 0) return <p>First add a fee plan, under Plans. It says how much the fee is and how often it comes.</p>;
        return <Loaded query={people}>{(list) => <ChargeForm plans={active} people={list.filter((p) => p.status === "active")} />}</Loaded>;
      }}
    </Loaded>
  );
}

function ChargeForm({ plans, people }: { plans: FeePlan[]; people: Person[] }) {
  const { organization } = useOrganization();
  const close = useClosePanel();
  const today = todayIn(organization.timezone);
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [start, setStart] = useState("");
  const [dueOn, setDueOn] = useState(today);
  const [kind, setKind] = useState<"everyone" | "category" | "people">("everyone");
  const [category, setCategory] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const plan = plans.find((p) => p.id === planId);
  const periods = plan && plan.period !== "once" ? periodsFor(plan.period, today) : null;
  // A plan with another period starts at the period that is now.
  const periodStart = !periods ? today : periods.options.some((o) => o.value === start) ? start : periods.now;
  const categories = choices("Choose…", people.filter((p) => p.category).map((p) => ({ value: p.category, label: p.category })));
  const chosen = people.filter((p) => kind === "everyone" || (kind === "category" ? category !== "" && p.category === category : ids.includes(p.id)));
  const listed = people.filter((p) => matches(`${p.name} ${p.memberNo}`, search));
  const count = `${chosen.length} ${chosen.length === 1 ? "person" : "people"}`;
  const total = taka((BigInt(plan?.amount ?? "0") * BigInt(chosen.length)).toString());
  const period = periods?.options.find((o) => o.value === periodStart)?.label ?? formatDay(periodStart);
  const send = async () => {
    const who = kind === "people" ? { kind, personIds: chosen.map((p) => p.id) } : kind === "category" ? { kind, category } : { kind };
    const { created, skipped } = await callApi("POST", `/organizations/${organization.id}/dues/charge`, chargedSchema, { planId, periodStart, dueOn, who });
    close();
    notify(`${created} ${created === 1 ? "person was" : "people were"} charged.${skipped > 0 ? ` ${skipped} ${skipped === 1 ? "was" : "were"} skipped: already charged, or not active.` : ""}`);
  };
  return (
    <>
      <p className="text-sm">This writes down who owes what. No money moves, and nobody has to approve it. A fee charged by mistake can be waived.</p>
      <label className={FIELD}>
        Plan
        <select className={INPUT} value={planId} onChange={(e) => setPlanId(e.target.value)}>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}, {taka(p.amount)}</option>)}
        </select>
      </label>
      {periods && (
        <label className={FIELD}>
          For
          <select className={INPUT} value={periodStart} onChange={(e) => setStart(e.target.value)}>
            {periods.options.map((o) => <option key={o.value} value={o.value}>{o.label}{o.value === periods.now && " (now)"}</option>)}
          </select>
        </label>
      )}
      <label className={FIELD}>Pay by<input type="date" className={INPUT} value={dueOn} onChange={(e) => setDueOn(e.target.value)} /></label>
      <label className={FIELD}>
        Who
        <select className={INPUT} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="everyone">Every active person</option>
          {categories.length > 1 && <option value="category">One category</option>}
          <option value="people">People I choose</option>
        </select>
      </label>
      {kind === "category" && (
        <label className={FIELD}>
          Category
          <select className={INPUT} value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      )}
      {kind === "people" && (
        <fieldset className="space-y-3">
          <legend className="sr-only">People to charge</legend>
          <div className="flex"><Search label="Search by name or number" value={search} onChange={setSearch} /></div>
          <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
            {listed.slice(0, LISTED).map((p) => (
              <li key={p.id}>
                <label className="hover:bg-accent flex items-center gap-3 px-3 py-2 text-sm">
                  <input type="checkbox" checked={ids.includes(p.id)} onChange={(e) => setIds(e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id))} />
                  <span className="min-w-0 break-words">{p.name} <span className="text-muted-foreground">No. {p.memberNo}</span></span>
                </label>
              </li>
            ))}
          </ul>
          {listed.length > LISTED && <p className="text-muted-foreground text-sm">The first {LISTED} of {listed.length} are shown. Search to find the others.</p>}
        </fieldset>
      )}
      <div role="status" className="bg-background space-y-1 rounded-lg border p-4">
        <p className="text-muted-foreground text-sm">{plan?.name}, {period}</p>
        <p className="text-2xl font-semibold tracking-tight break-words">{total}</p>
        <p className="text-sm">{count}, {taka(plan?.amount ?? "0")} each{dueOn && `, to pay by ${formatDay(dueOn)}`}.</p>
        <p className="text-muted-foreground text-sm">Someone who already has this fee{periods && " for the same time"} is not charged again.</p>
      </div>
      {chosen.length === 0 ? <p className="text-sm">{people.length === 0 ? "Nobody active is in the member register yet." : "Choose who to charge."}</p>
        : dueOn === "" ? <p className="text-sm">Choose the last day to pay.</p>
        : kind === "people" && chosen.length > MOST ? <p className="text-sm">Choose at most {MOST} people at a time.</p>
        : <ActionButton key={`${planId} ${periodStart} ${dueOn} ${kind} ${category} ${ids.length}`} label={`Charge ${count}`} primary confirm={`Charge ${count}, ${total} together?`} run={send} />}
    </>
  );
}
