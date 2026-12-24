import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The first column is text and the others are numbers, or all are text with `text`. On a phone, each row of a table with
 * three or more columns becomes a card with the column names in it. The roles keep it a table for screen readers there.
 */
export function Table({ head, rows, foot, keys, text = false }: { head: string[]; rows: ReactNode[][]; foot?: ReactNode[]; /** One for each row, when rows can move or disappear. */ keys?: string[]; text?: boolean }) {
  const cards = head.length > 2;
  const cell = (i: number) =>
    cn(
      "py-2.5",
      i === 0 ? "text-left" : text ? "pl-6 text-left" : "pl-6 text-right tabular-nums whitespace-nowrap",
      cards && (i === 0 ? "max-sm:block max-sm:pt-0 max-sm:pb-1.5 max-sm:font-medium" : "max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-4 max-sm:py-1 max-sm:pl-0 max-sm:text-right max-sm:whitespace-normal max-sm:empty:hidden"),
      cards && i > 0 && head[i] && "max-sm:before:text-muted-foreground max-sm:before:shrink-0 max-sm:before:font-normal max-sm:before:content-[attr(data-label)]",
    );
  const line = cards ? "max-sm:block max-sm:py-3.5" : "";
  const body = cards ? "max-sm:block" : "";
  const cells = (row: ReactNode[]) => row.map((value, i) => <td key={i} role="cell" data-label={head[i]} className={cell(i)}>{value}</td>);
  return (
    <div className="relative overflow-x-auto" role="region" aria-label={`Table: ${head.filter(Boolean).join(", ")}`} tabIndex={0}>
      <table role="table" className={cn("w-full text-sm", body)}>
        <thead role="rowgroup" className={cards ? "max-sm:sr-only" : undefined}>
          <tr role="row" className="text-muted-foreground border-b">
            {head.map((h, i) => <th key={h} role="columnheader" scope="col" className={cn("py-2.5 font-medium", i > 0 && "pl-6", i === 0 || text ? "text-left" : "text-right whitespace-nowrap")}>{h || <span className="sr-only">Actions</span>}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup" className={body}>
          {rows.map((row, r) => <tr key={keys?.[r] ?? r} role="row" className={cn("border-b last:border-0", line)}>{cells(row)}</tr>)}
        </tbody>
        {foot && (
          <tfoot role="rowgroup" className={body}>
            <tr role="row" className={cn("border-t font-semibold", line)}>{cells(foot)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-muted-foreground text-sm">{label}</dt>
          <dd className="text-lg font-semibold break-words tabular-nums sm:text-xl">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
