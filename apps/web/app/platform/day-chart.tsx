"use client";

import { useState } from "react";
import { Disclosure } from "@/components/app-ui";
import { Table } from "@/components/ui/data";
import { formatDay } from "@/lib/dates";

type Day = { day: string; count: number };

/** One column for each day. The day under the pointer is written out above, and the table has every number. */
export function DayChart({ name, days }: { name: string; days: Day[] }) {
  const [at, setAt] = useState<number>();
  const top = Math.max(...days.map((d) => d.count), 1);
  const day = at === undefined ? undefined : days[at];
  return (
    <figure className="space-y-3">
      <div aria-hidden>
        <p className="text-muted-foreground flex h-5 justify-between text-xs tabular-nums">
          {day ? <span className="text-foreground font-medium">{formatDay(day.day)}: {day.count}</span> : <span>Most in a day: {Math.max(...days.map((d) => d.count))}</span>}
        </p>
        <div className="reveal mt-2 flex h-32 border-b" onPointerLeave={() => setAt(undefined)}>
          {days.map((d, i) => (
            // The whole height reacts, because a column can be very low.
            <div key={d.day} className="flex h-full flex-1 items-end px-px" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
              <div className={`w-full rounded-t-[3px] bg-(--chart-1) transition-opacity ${at !== undefined && at !== i ? "opacity-40" : ""}`} style={{ height: d.count === 0 ? 0 : `max(${(d.count / top) * 100}%, 3px)` }} />
            </div>
          ))}
        </div>
        <p className="text-muted-foreground flex justify-between pt-1.5 text-xs"><span>{formatDay(days[0]?.day ?? "")}</span><span>Today</span></p>
      </div>
      <Disclosure label="Show as a table">
        <Table head={["Day (UTC)", name]} rows={days.toReversed().map((d) => [formatDay(d.day), d.count])} />
      </Disclosure>
    </figure>
  );
}
