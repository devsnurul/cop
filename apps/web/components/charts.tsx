"use client";

import { useState, type ReactNode } from "react";
import { Empty } from "@/components/app-ui";
import { Table, taka } from "@/components/finance";
import { lazyPart } from "@/components/lazy-part";
import { Button } from "@/components/ui/button";

/** Drawing only. The exact amount stays in the row, and that is what the tooltip and the table show. */
export type Row = { label: string; amounts: string[] };
export type PlotProps = { kind: "columns" | "trend" | "bars"; names: string[]; rows: Row[] };

// The drawing library is as big as the rest of the page, so it loads when a chart is about to be seen.
const Plot = lazyPart(() => import("@/components/plots"));

/** The same rows as a drawing or as a table. */
function Frame({ title, note, head, height, ...plot }: PlotProps & { title: string; note?: ReactNode; head: string; height: number }) {
  const { names, rows } = plot;
  const [asTable, setAsTable] = useState(false);
  const [near, setNear] = useState(false);
  const watch = (box: HTMLDivElement | null) => {
    if (!box) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "400px" });
    observer.observe(box);
    return () => observer.disconnect();
  };
  const table = <Table head={[head, ...names]} rows={rows.map((r) => [r.label, ...r.amounts.map(taka)])} />;
  const empty = rows.every((r) => r.amounts.every((a) => a === "0"));
  return (
    <figure className="min-w-0 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <figcaption>
          <h3 className="font-semibold">{title}</h3>
          {note && <p className="text-muted-foreground text-sm">{note}</p>}
        </figcaption>
        {!empty && <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setAsTable(!asTable)}>{asTable ? "Show the chart" : "Show as a table"}<span className="sr-only">: {title}</span></Button>}
      </div>
      {empty ? <Empty>There is nothing to draw yet. The chart fills in as entries are posted.</Empty> : asTable ? table : near ? <div aria-hidden style={{ height }}><Plot {...plot} /></div> : (
        // Printing doesn't scroll, so a chart that was never near is printed as its table.
        <div ref={watch} style={{ height }} className="print:h-auto!"><div className="hidden print:block">{table}</div></div>
      )}
    </figure>
  );
}

type Chart = { title: string; note?: ReactNode; rows: Row[] };
export const Columns = ({ names, ...chart }: Chart & { names: string[] }) => <Frame {...chart} kind="columns" head="Month" names={names} height={240} />;
export const Trend = ({ name, ...chart }: Chart & { name: string }) => <Frame {...chart} kind="trend" head="Month" names={[name]} height={240} />;
export const Bars = ({ name, ...chart }: Chart & { head: string; name: string }) => <Frame {...chart} kind="bars" names={[name]} height={chart.rows.length * 36 + 40} />;
