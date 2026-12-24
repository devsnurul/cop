import type { ReactNode } from "react";

/** The first column is text, the others are numbers. */
export function Table({ head, rows, foot }: { head: string[]; rows: ReactNode[][]; foot?: ReactNode[] }) {
  const cell = (i: number) => (i === 0 ? "py-2.5 text-left" : "py-2.5 pl-6 text-right tabular-nums whitespace-nowrap");
  return (
    <div className="overflow-x-auto" role="region" aria-label={`Table: ${head.join(", ")}`} tabIndex={0}>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-muted-foreground border-b">{head.map((h, i) => <th key={h} scope="col" className={`${cell(i)} font-medium`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b last:border-0">{row.map((value, i) => <td key={i} className={cell(i)}>{value}</td>)}</tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr className="border-t font-semibold">{foot.map((value, i) => <td key={i} className={cell(i)}>{value}</td>)}</tr>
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
