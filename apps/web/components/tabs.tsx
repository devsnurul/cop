"use client";

import { useSearchParams } from "next/navigation";
import { Tabs as Radix } from "radix-ui";
import type { ReactNode } from "react";

export type Tab = { value: string; label: string; count?: number | undefined; content: ReactNode };

/** The open tab is in the address, so a reload, a link or a visit to Google comes back to it. One tab alone is shown without the row of tabs. */
export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  const query = useSearchParams();
  const [first] = tabs;
  if (!first) return null;
  if (tabs.length === 1) return first.content;
  const wanted = query.get("tab");
  const choose = (value: string) => {
    const next = new URLSearchParams(query);
    next.set("tab", value);
    window.history.replaceState(null, "", `?${next.toString()}`);
  };
  return (
    <Radix.Root value={tabs.some((t) => t.value === wanted) && wanted ? wanted : first.value} onValueChange={choose} className="space-y-6">
      <Radix.List aria-label={label} className="flex gap-6 overflow-x-auto shadow-[inset_0_-1px_var(--border)]">
        {tabs.map((tab) => (
          <Radix.Trigger
            key={tab.value}
            value={tab.value}
            className="text-muted-foreground hover:text-foreground data-[state=active]:border-primary data-[state=active]:text-foreground flex shrink-0 items-center gap-2 border-b-2 border-transparent py-2.5 text-sm font-medium transition-colors focus-visible:-outline-offset-2"
          >
            {tab.label}
            {tab.count !== undefined && tab.count > 0 && <span className="bg-secondary text-secondary-foreground rounded-full px-1.5 text-xs tabular-nums">{tab.count}</span>}
          </Radix.Trigger>
        ))}
      </Radix.List>
      {tabs.map((tab) => <Radix.Content key={tab.value} value={tab.value} className="space-y-6">{tab.content}</Radix.Content>)}
    </Radix.Root>
  );
}
