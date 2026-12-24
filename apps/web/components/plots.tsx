"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { PlotProps, Row } from "@/components/charts";
import { taka } from "@/components/finance";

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

/** The drawing inside a chart. Only charts.tsx uses it, and loads it late. */
export default function Plot(props: PlotProps) {
  return (
    <div className="reveal h-full">
      <ResponsiveContainer>{props.kind === "columns" ? columns(props) : props.kind === "trend" ? trend(props) : bars(props)}</ResponsiveContainer>
    </div>
  );
}

const columns = ({ names, rows }: PlotProps) => (
  <BarChart data={plot(rows)} barGap={2} accessibilityLayer={false}>
    <CartesianGrid vertical={false} stroke="var(--border)" />
    <XAxis dataKey="label" {...AXIS} minTickGap={8} />
    <YAxis {...AXIS} width={52} tickFormatter={(v: number) => compact.format(v)} />
    <Tooltip cursor={{ fill: "var(--accent)" }} content={(p) => <Tip {...p} names={names} />} />
    <Legend itemSorter={null} formatter={(value: string) => <span style={{ color: "var(--foreground)" }}>{value}</span>} />
    {names.map((name, i) => <Bar key={name} name={name} dataKey={`s${i}`} fill={COLORS[i] ?? ""} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}
  </BarChart>
);

const trend = ({ names, rows }: PlotProps) => (
  <AreaChart data={plot(rows)} accessibilityLayer={false}>
    <CartesianGrid vertical={false} stroke="var(--border)" />
    <XAxis dataKey="label" {...AXIS} minTickGap={8} />
    <YAxis {...AXIS} width={52} tickFormatter={(v: number) => compact.format(v)} />
    <Tooltip cursor={{ stroke: "var(--muted-foreground)" }} content={(p) => <Tip {...p} names={names} />} />
    <Area dataKey="s0" stroke={COLORS[0] ?? ""} strokeWidth={2} fill={COLORS[0] ?? ""} fillOpacity={0.1} dot={false} activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }} isAnimationActive={false} />
  </AreaChart>
);

const bars = ({ names, rows }: PlotProps) => (
  <BarChart data={plot(rows)} layout="vertical" accessibilityLayer={false}>
    <CartesianGrid horizontal={false} stroke="var(--border)" />
    <XAxis type="number" {...AXIS} tickFormatter={(v: number) => compact.format(v)} />
    <YAxis type="category" dataKey="label" {...AXIS} width={110} tickFormatter={(v: string) => (v.length > 15 ? `${v.slice(0, 14)}…` : v)} />
    <Tooltip cursor={{ fill: "var(--accent)" }} content={(p) => <Tip {...p} names={names} />} />
    <Bar dataKey="s0" fill={COLORS[0] ?? ""} maxBarSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false} />
  </BarChart>
);
