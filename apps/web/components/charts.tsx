"use client";

import { useState, type ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Empty } from "@/components/app-ui";
import { Table, taka } from "@/components/finance";
import { Button } from "@/components/ui/button";

/** Drawing only. The exact amount stays in the row, and that is what the tooltip and the table show. */
export type Row = { label: string; amounts: string[] };
const COLORS = ["var(--chart-1)", "var(--chart-2)"];
const plot = (rows: Row[]) => rows.map((r) => ({ ...r, ...Object.fromEntries(r.amounts.map((a, i) => [`s${i}`, Number(a) / 100])) }));
const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const TICK = { fill: "var(--muted-foreground)", fontSize: 12 };
const AXIS = { tick: TICK, tickLine: false, axisLine: false } as const;

function Tip({ active, payload, names }: { active?: boolean; payload?: readonly { payload?: unknown }[]; names: string[] }) {
  const row = payload?.[0]?.payload as Row | undefined;
  if (!active || !row) return null;
  return (
    <div className="bg-card rounded-md border px-3 py-2 text-sm shadow-lg shadow-black/10">
      <p className="text-muted-foreground">{row.label}</p>
      {names.map((name, i) => (
        <p key={name} className="flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-3" style={{ background: COLORS[i] }} />
          <strong className="font-medium tabular-nums">{taka(row.amounts[i] ?? "0")}</strong> <span className="text-muted-foreground">{name}</span>
        </p>
      ))}
    </div>
  );
}

/** The same rows as a drawing or as a table. */
function Frame({ title, note, head, names, rows, height, children }: { title: string; note?: ReactNode; head: string; names: string[]; rows: Row[]; height: number; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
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
      {empty ? <Empty>There is nothing to draw yet. The chart fills in as entries are posted.</Empty> : asTable ? <Table head={[head, ...names]} rows={rows.map((r) => [r.label, ...r.amounts.map(taka)])} /> : <div aria-hidden className="reveal" style={{ height }}>{children}</div>}
    </figure>
  );
}

export function Columns({ title, note, names, rows }: { title: string; note?: ReactNode; names: string[]; rows: Row[] }) {
  return (
    <Frame title={title} note={note} head="Month" names={names} rows={rows} height={240}>
      <ResponsiveContainer>
        <BarChart data={plot(rows)} barGap={2} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="label" {...AXIS} minTickGap={8} />
          <YAxis {...AXIS} width={52} tickFormatter={(v: number) => compact.format(v)} />
          <Tooltip cursor={{ fill: "var(--accent)" }} content={(p) => <Tip {...p} names={names} />} />
          <Legend itemSorter={null} formatter={(value: string) => <span style={{ color: "var(--foreground)" }}>{value}</span>} />
          {names.map((name, i) => <Bar key={name} name={name} dataKey={`s${i}`} fill={COLORS[i] ?? ""} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export function Trend({ title, note, name, rows }: { title: string; note?: ReactNode; name: string; rows: Row[] }) {
  return (
    <Frame title={title} note={note} head="Month" names={[name]} rows={rows} height={240}>
      <ResponsiveContainer>
        <AreaChart data={plot(rows)} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="label" {...AXIS} minTickGap={8} />
          <YAxis {...AXIS} width={52} tickFormatter={(v: number) => compact.format(v)} />
          <Tooltip cursor={{ stroke: "var(--muted-foreground)" }} content={(p) => <Tip {...p} names={[name]} />} />
          <Area dataKey="s0" stroke={COLORS[0] ?? ""} strokeWidth={2} fill={COLORS[0] ?? ""} fillOpacity={0.1} dot={false} activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export function Bars({ title, note, head, name, rows }: { title: string; note?: ReactNode; head: string; name: string; rows: Row[] }) {
  return (
    <Frame title={title} note={note} head={head} names={[name]} rows={rows} height={rows.length * 36 + 40}>
      <ResponsiveContainer>
        <BarChart data={plot(rows)} layout="vertical" accessibilityLayer={false}>
          <CartesianGrid horizontal={false} stroke="var(--border)" />
          <XAxis type="number" {...AXIS} tickFormatter={(v: number) => compact.format(v)} />
          <YAxis type="category" dataKey="label" {...AXIS} width={110} tickFormatter={(v: string) => (v.length > 15 ? `${v.slice(0, 14)}…` : v)} />
          <Tooltip cursor={{ fill: "var(--accent)" }} content={(p) => <Tip {...p} names={[name]} />} />
          <Bar dataKey="s0" fill={COLORS[0] ?? ""} maxBarSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </Frame>
  );
}
