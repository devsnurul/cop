import { Search as Glass } from "lucide-react";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";

const BOX = "bg-card h-9 w-full rounded-md border px-2.5 text-sm";

/** One row above the list it narrows. */
export const Filters = ({ children }: { children: ReactNode }) => <div role="search" className="flex flex-wrap items-end gap-3 print:hidden">{children}</div>;

// Enter does nothing here: the list follows the typing, and a form around it must not be sent.
export const Search = ({ label, value, onChange }: { label: string; value: string; onChange: (text: string) => void }) => (
  <label className="relative min-w-48 flex-1">
    <span className="sr-only">{label}</span>
    <Glass aria-hidden className="text-muted-foreground pointer-events-none absolute top-2.5 left-2.5 size-4" />
    <input type="search" onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} placeholder={label} className={`${BOX} pl-8`} value={value} onChange={(e) => onChange(e.target.value)} />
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

/** A list to choose from, with a search above it when it is long. */
export function SearchSelect({ label, options, className, ...select }: Omit<ComponentProps<"select">, "children"> & { label: string; options: { value: string; label: string }[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [kept, setKept] = useState("");
  const found = options.filter((o) => o.value && matches(o.label, query));
  return (
    <div ref={box} className="grid gap-1.5">
      {options.length > 10 && (
        <div className="flex">
          <Search
            label={label} value={query}
            onChange={(text) => {
              // What is chosen now stays in the list, so a search never changes it.
              setKept(box.current?.querySelector("select")?.value ?? "");
              setQuery(text);
            }}
          />
        </div>
      )}
      <select {...select} className={className}>
        {options.filter((o) => !o.value || o.value === kept || found.includes(o)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <p role="status" className="text-muted-foreground text-xs font-normal">{query && (found.length === 0 ? "Nobody matches." : `${found.length} found. Choose from the list.`)}</p>
    </div>
  );
}

/** One choice for each different value, in alphabetical order. */
export const choices = (all: string, values: { value: string; label: string }[]) => [
  { value: "", label: all }, ...[...new Map(values.map((v) => [v.value, v])).values()].sort((a, b) => a.label.localeCompare(b.label)),
];
