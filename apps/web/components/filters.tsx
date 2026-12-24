import { Search as Glass } from "lucide-react";
import type { ReactNode } from "react";

const BOX = "bg-card h-9 w-full rounded-md border px-2.5 text-sm";

/** One row above the list it narrows. */
export const Filters = ({ children }: { children: ReactNode }) => <div role="search" className="flex flex-wrap items-end gap-3 print:hidden">{children}</div>;

export const Search = ({ label, value, onChange }: { label: string; value: string; onChange: (text: string) => void }) => (
  <label className="relative min-w-48 flex-1">
    <span className="sr-only">{label}</span>
    <Glass aria-hidden className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 size-4" />
    <input type="search" placeholder={label} className={`${BOX} pl-8`} value={value} onChange={(e) => onChange(e.target.value)} />
  </label>
);

export const Pick = ({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) => (
  <label className="text-muted-foreground grid max-w-full min-w-36 gap-1 text-xs max-sm:flex-1">
    {label}
    <select className={`${BOX} text-foreground`} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>
);

/** Every word must be somewhere in the text. */
export const matches = (text: string, query: string) => query.toLowerCase().split(/\s+/).every((word) => text.toLowerCase().includes(word));

/** One choice for each different value, in alphabetical order. */
export const choices = (all: string, values: { value: string; label: string }[]) => [
  { value: "", label: all }, ...[...new Map(values.map((v) => [v.value, v])).values()].sort((a, b) => a.label.localeCompare(b.label)),
];
