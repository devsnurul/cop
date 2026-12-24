import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** For drawing only: hundredths of a percent, between 0 and 100. Amounts are always written out beside it. */
const width = (part: bigint, whole: bigint) => (whole <= 0n || part <= 0n ? 0 : Number(((part < whole ? part : whole) * 10_000n) / whole) / 100);
export const add = (amounts: string[]) => amounts.reduce((sum, a) => sum + BigInt(a), 0n);

export type Figure = { label: string; value: ReactNode; note?: ReactNode };
/** The few numbers a page leads with. */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12.5rem),1fr))] gap-x-8 gap-y-6">
      {items.map(({ label, value, note }) => (
        <div key={label} className="min-w-0">
          <dt className="text-muted-foreground text-sm">{label}</dt>
          <dd className="pt-0.5 text-2xl leading-tight font-semibold tracking-tight break-words">{value}</dd>
          {note && <dd className="text-muted-foreground pt-1 text-sm">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** How much of a whole there is. The numbers are in the text beside it. */
export const Meter = ({ part, whole, className }: { part: string; whole: string; className?: string }) => (
  <div aria-hidden className={cn("bg-secondary h-1.5 overflow-hidden rounded-full", className)}>
    <div className="bg-primary h-full rounded-full" style={{ width: `${width(BigInt(part), BigInt(whole))}%` }} />
  </div>
);

/** Solid is money that is there. Stripes are a change that exists only on paper, everywhere in the app. */
const TONES = {
  solid: "bg-primary",
  soft: "bg-primary/50",
  paper: "bg-[repeating-linear-gradient(135deg,var(--primary)_0_2px,transparent_2px_5px)]",
  other: "bg-muted-foreground/40",
};
export type Part = { label: string; amount: string; text: string; tone: keyof typeof TONES };

/** One whole split into parts, with every amount listed under the bar. */
export function Split({ parts }: { parts: Part[] }) {
  const shown = parts.filter((p) => BigInt(p.amount) > 0n);
  const whole = add(shown.map((p) => p.amount));
  if (shown.length === 0) return null;
  return (
    <div className="space-y-3">
      <div aria-hidden className="reveal flex h-3 gap-0.5 overflow-hidden rounded-full">
        {shown.map((p) => <div key={p.label} className={cn("min-w-1", TONES[p.tone])} style={{ flexGrow: width(BigInt(p.amount), whole) }} />)}
      </div>
      <ul className="flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
        {shown.map((p) => (
          <li key={p.label} className="flex items-center gap-2">
            <span aria-hidden className={cn("size-2.5 shrink-0 rounded-[3px]", TONES[p.tone])} />
            <span className="text-muted-foreground">{p.label}</span> <span className="font-medium tabular-nums">{p.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Two results that must never be read as one number. */
export function Results({ realized, paper }: { realized: ReactNode; paper: ReactNode }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {([["solid", "Realized", realized, "Money that was really earned or lost. Only this can be shared."], ["paper", "On paper", paper, "What a valuation says. It can still change, and it can't be shared."]] as const).map(([tone, label, value, note]) => (
        <div key={label} className="bg-background relative min-w-0 overflow-hidden rounded-lg border p-4 pl-6">
          <span aria-hidden className={cn("absolute inset-y-0 left-0 w-2", TONES[tone])} />
          <dt className="text-sm font-medium">{label}</dt>
          <dd className="text-xl font-semibold break-words">{value}</dd>
          <dd className="text-muted-foreground pt-1 text-sm">{note}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Bars on one baseline, so the parts can be compared. */
export function PartBars({ rows, whole }: { rows: { id: string; name: string; amount: string; text: string }[]; whole: string }) {
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.id} className="space-y-1.5 text-sm">
          <div className="flex justify-between gap-4"><span className="min-w-0 break-words">{r.name}</span><span className="font-medium tabular-nums">{r.text}</span></div>
          <Meter part={r.amount} whole={whole} className="reveal h-2" />
        </li>
      ))}
    </ul>
  );
}
