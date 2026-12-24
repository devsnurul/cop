import { formatTaka } from "@cop/contracts";
import { cn } from "@/lib/utils";

/** Made-up people, always shown as example data. Amounts are poisha. Each gets the same part of the profit as they paid in. */
export const EXAMPLE = [
  { name: "Farhana", percent: 40, paid: "4000000", profit: "320000" },
  { name: "Tanvir", percent: 25, paid: "2500000", profit: "200000" },
  { name: "Nusrat", percent: 20, paid: "2000000", profit: "160000" },
  { name: "Imran", percent: 15, paid: "1500000", profit: "120000" },
];
const TINTS = ["opacity-90", "opacity-70", "opacity-50", "opacity-35"];
const ROW = 64;
const SCALE = 1.6; // The fund is 160 high, so 1% is 1.6.

/** One band for each part, as thick as its percent where it meets the fund. At its own row a thick one is cut to the height of the row. Three or four parts that add up to 100. */
export function Bands({ parts = EXAMPLE.map((p) => p.percent), className }: { parts?: number[]; className?: string }) {
  const height = ROW * parts.length;
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden className={cn("fill-primary w-full", parts.length === 3 ? "h-48" : "h-64", className)}>
      {parts.map((percent, i) => {
        const size = percent * SCALE;
        const start = Math.min(size, ROW - 2);
        const from = ROW * (i + 0.5) - start / 2;
        const to = (height - 100 * SCALE) / 2 + parts.slice(0, i).reduce((sum, p) => sum + p, 0) * SCALE;
        return <path key={i} className={TINTS[i]} d={`M0 ${from}C55 ${from} 45 ${to} 100 ${to}V${to + size}C45 ${to + size} 55 ${from + start} 0 ${from + start}Z`} />;
      })}
    </svg>
  );
}

/** Who owns how much, as pieces with slanted sides that fit into each other. The amounts are in the text beside it. */
export function Parts({ className }: { className?: string }) {
  const edge = (at: number) => EXAMPLE.slice(0, at).reduce((sum, p) => sum + p.percent, 0) * 10;
  const lean = (at: number) => (at === 0 || at === EXAMPLE.length ? 0 : at % 2 ? 9 : -9);
  return (
    <svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden className={cn("fill-primary reveal h-9 w-full", className)}>
      {EXAMPLE.map(({ name }, i) => {
        const [left, right] = [edge(i) + (i === 0 ? 0 : 3), edge(i + 1) - (i === EXAMPLE.length - 1 ? 0 : 3)];
        return <path key={name} className={TINTS[i]} d={`M${left + lean(i)} 0H${right + lean(i + 1)}L${right - lean(i + 1)} 40H${left - lean(i)}Z`} />;
      })}
    </svg>
  );
}

export type Part = { name: string; percent: number; amount: string };
const People = ({ parts, className }: { parts: Part[]; className?: string }) => (
  <ul className={className}>
    {parts.map((p) => (
      <li key={p.name} className="flex h-16 flex-col justify-center leading-tight">
        <span className="text-muted-foreground text-xs sm:text-sm">{p.name}</span>
        <span className="text-sm font-semibold tabular-nums sm:text-lg">{p.amount}</span>
      </li>
    ))}
  </ul>
);
const example = (amount: "paid" | "profit") => EXAMPLE.map((p) => ({ ...p, amount: `৳${formatTaka(p[amount]).replace(".00", "")}` }));

/** Money that comes together on the left and goes apart on the right. Without other words, it is the example on the first page. */
export function Flow({ from = example("paid"), to = example("profit"), heads = ["Paid in", "Profit"], middle = ["Shop fund", "৳1,00,000", "earned ৳8,000"], children = "Example data. Four people pay in different amounts, and the profit is split in the same proportions." }: {
  from?: Part[]; to?: Part[]; heads?: [string, string]; middle?: [string, string, string]; children?: string;
}) {
  return (
    <figure>
      <div className="grid grid-cols-[auto_1fr_auto_1fr_auto] items-center">
        <p className="text-muted-foreground col-span-3 pb-2 text-xs sm:text-sm">{heads[0]}</p>
        <p className="text-muted-foreground col-span-2 pb-2 text-right text-xs sm:text-sm">{heads[1]}</p>
        <People parts={from} className="pr-2 sm:pr-5" />
        <Bands parts={from.map((p) => p.percent)} className="reveal" />
        <div className="bg-primary text-primary-foreground relative -mx-px flex h-40 w-20 flex-col items-center justify-center rounded-sm text-center leading-tight sm:w-44">
          <span className="text-xs sm:text-sm">{middle[0]}</span>
          <span className="text-sm font-semibold tabular-nums sm:text-2xl">{middle[1]}</span>
          <span className="text-xs max-sm:hidden">{middle[2]}</span>
        </div>
        <Bands parts={to.map((p) => p.percent)} className="reveal reveal-late -scale-x-100" />
        <People parts={to} className="pl-2 text-right sm:pl-5" />
      </div>
      <figcaption className="text-muted-foreground pt-6 text-xs text-balance sm:text-sm">{children}</figcaption>
    </figure>
  );
}

/** One row for each person, one piece for each month or practice. A piece is full or missing. */
export function Strips({ rows, children }: { rows: { name: string; pieces: boolean[]; total: string }[]; children: string }) {
  return (
    <figure>
      <ul className="space-y-1">
        {rows.map(({ name, pieces, total }) => (
          <li key={name} className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-3 text-sm sm:grid-cols-[7rem_minmax(0,1fr)_6rem] sm:gap-5">
            <span className="truncate">{name}</span>
            <svg viewBox={`0 0 ${pieces.length * 40} 26`} preserveAspectRatio="none" aria-hidden className="text-primary fill-primary reveal h-6 w-full sm:h-7">
              {pieces.map((full, i) => <path key={i} d={`M${i * 40 + 5} 2H${i * 40 + 37}L${i * 40 + 33} 24H${i * 40 + 1}Z`} className={full ? "opacity-80" : "opacity-15"} />)}
            </svg>
            <span className="text-right font-semibold tabular-nums">{total}</span>
          </li>
        ))}
      </ul>
      <figcaption className="text-muted-foreground pt-5 text-xs text-balance sm:text-sm">{children}</figcaption>
    </figure>
  );
}
