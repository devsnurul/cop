"use client";

import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Disclosure } from "@/components/app-ui";
import { Table, taka } from "@/components/finance";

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
    <div className="bg-card rounded-md border p-2 text-sm shadow-sm">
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

function Frame({ title, head, names, rows, height, children }: { title: string; head: string; names: string[]; rows: Row[]; height: number; children: ReactNode }) {
  return (
    <figure className="space-y-3">
      <figcaption className="font-medium">{title}</figcaption>
      <div aria-hidden className="reveal" style={{ height }}>{children}</div>
      <Disclosure label="Show as a table">
        <Table head={[head, ...names]} rows={rows.map((r) => [r.label, ...r.amounts.map(taka)])} />
      </Disclosure>
    </figure>
  );
}

export function Columns({ title, names, rows }: { title: string; names: string[]; rows: Row[] }) {
  return (
    <Frame title={title} head="Month" names={names} rows={rows} height={260}>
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

export function Trend({ title, name, rows }: { title: string; name: string; rows: Row[] }) {
  return (
    <Frame title={title} head="Month" names={[name]} rows={rows} height={220}>
      <ResponsiveContainer>
        <LineChart data={plot(rows)} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="label" {...AXIS} minTickGap={8} />
          <YAxis {...AXIS} width={52} tickFormatter={(v: number) => compact.format(v)} />
          <Tooltip cursor={{ stroke: "var(--muted-foreground)" }} content={(p) => <Tip {...p} names={[name]} />} />
          <Line dataKey="s0" stroke={COLORS[0] ?? ""} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export function Bars({ title, head, name, rows }: { title: string; head: string; name: string; rows: Row[] }) {
  return (
    <Frame title={title} head={head} names={[name]} rows={rows} height={rows.length * 36 + 40}>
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
