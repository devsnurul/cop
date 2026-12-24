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
const HEIGHT = ROW * EXAMPLE.length;
const SCALE = 1.6; // The fund is 160 high, so 1% is 1.6.
const TOP = (HEIGHT - 100 * SCALE) / 2;

/** One band for each person, as thick as the part they own, from their row to their place in the fund. */
export function Bands({ className }: { className?: string }) {
  return (
    <svg viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden className={cn("fill-primary h-64 w-full", className)}>
      {EXAMPLE.map(({ name, percent }, i) => {
        const size = percent * SCALE;
        const from = ROW * (i + 0.5) - size / 2;
        const to = TOP + EXAMPLE.slice(0, i).reduce((sum, p) => sum + p.percent, 0) * SCALE;
        return <path key={name} className={TINTS[i]} d={`M0 ${from}C55 ${from} 45 ${to} 100 ${to}V${to + size}C45 ${to + size} 55 ${from + size} 0 ${from + size}Z`} />;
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

const People = ({ amount, className }: { amount: "paid" | "profit"; className?: string }) => (
  <ul className={className}>
    {EXAMPLE.map((p) => (
      <li key={p.name} className="flex h-16 flex-col justify-center leading-tight">
        <span className="text-muted-foreground text-xs sm:text-sm">{p.name}</span>
        <span className="text-sm font-semibold tabular-nums sm:text-lg">৳{formatTaka(p[amount]).replace(".00", "")}</span>
      </li>
    ))}
  </ul>
);

export function Flow() {
  return (
    <figure>
      <div className="grid grid-cols-[auto_1fr_auto_1fr_auto] items-center">
        <p className="text-muted-foreground col-span-4 pb-2 text-xs sm:text-sm">Paid in</p>
        <p className="text-muted-foreground pb-2 text-right text-xs sm:text-sm">Profit</p>
        <People amount="paid" className="pr-2 sm:pr-5" />
        <Bands className="reveal" />
        <div className="bg-primary text-primary-foreground relative -mx-px flex h-40 w-20 flex-col items-center justify-center rounded-sm text-center leading-tight sm:w-44">
          <span className="text-xs sm:text-sm">Shop fund</span>
          <span className="text-sm font-semibold tabular-nums sm:text-2xl">৳1,00,000</span>
          <span className="text-xs max-sm:hidden">earned ৳8,000</span>
        </div>
        <Bands className="reveal reveal-late -scale-x-100" />
        <People amount="profit" className="pl-2 text-right sm:pl-5" />
      </div>
      <figcaption className="text-muted-foreground pt-6 text-xs text-balance sm:text-sm">Example data. Four people pay in different amounts, and the profit is split in the same proportions.</figcaption>
    </figure>
  );
}
