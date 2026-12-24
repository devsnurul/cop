"use client";

import { toUtc, type ClubEvent } from "@cop/contracts";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Empty, Failure, Loaded, Retry, Section } from "@/components/app-ui";
import { EVENT_KIND, EventPanel, EventRows, useEvents } from "@/components/events";
import { choices, Filters, Pick } from "@/components/filters";
import { useOrganization } from "@/components/organization";
import { Tabs } from "@/components/tabs";
import { Button } from "@/components/ui/button";
import { dayIn, formatClock, formatWeekday, todayIn } from "@/lib/dates";
import { cn, groupBy } from "@/lib/utils";

const DAY = 86_400_000;
/** The API finds events by when they start, so this much earlier also finds what is still going on. */
const LONGEST = 7 * DAY;
/** The first day of the month that is `by` months later, as YYYY-MM-DD. */
const monthStart = (day: string, by = 0) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 10);

export default function Page() {
  return (
    <Tabs
      label="Events"
      tabs={[
        { value: "upcoming", label: "Upcoming", content: <Upcoming /> },
        { value: "calendar", label: "Calendar", content: <Calendar /> },
        { value: "past", label: "Past", content: <Past /> },
      ]}
    />
  );
}

const Add = () => {
  const { can } = useOrganization();
  return can("event.manage") ? <EventPanel /> : null;
};

/** Shows a choice of teams above the events, once there is more than one to choose. */
function ByTeam({ events, children }: { events: ClubEvent[]; children: (events: ClubEvent[]) => ReactNode }) {
  const [team, setTeam] = useState("");
  const options = choices("Every team", events.flatMap((e) => (e.teamId && e.teamName ? [{ value: e.teamId, label: e.teamName }] : [])));
  const wanted = options.some((o) => o.value === team) ? team : "";
  return (
    <>
      {options.length > 1 && <Filters><Pick label="Team" value={wanted} onChange={setTeam} options={options} /></Filters>}
      {children(events.filter((e) => !wanted || e.teamId === wanted))}
    </>
  );
}

function Days({ events }: { events: ClubEvent[] }) {
  const { timezone } = useOrganization().organization;
  const today = todayIn(timezone);
  const tomorrow = new Date(Date.parse(today) + DAY).toISOString().slice(0, 10);
  return groupBy(events, (e) => dayIn(e.startsAt, timezone)).map(([day, ofDay]) => (
    <section key={day} aria-label={formatWeekday(day)}>
      <h3 className="border-b pb-2 text-sm font-semibold">{day === today ? "Today, " : day === tomorrow ? "Tomorrow, " : ""}{formatWeekday(day)}</h3>
      <EventRows events={ofDay} />
    </section>
  ));
}

function Upcoming() {
  const { can } = useOrganization();
  const [now] = useState(() => Date.now());
  const events = useEvents({ from: new Date(now - LONGEST).toISOString() });
  const next = events.data?.filter((e) => Date.parse(e.endsAt) > now);
  return (
    <Section title="Coming up" action={<Add />}>
      <Loaded query={{ ...events, data: next }} empty={can("event.manage") ? "Nothing is planned. Use Add an event for the next practice, match or meeting." : "Nothing is planned yet."}>
        {(all) => <ByTeam events={all}>{(some) => <div className="space-y-6"><Days events={some} /></div>}</ByTeam>}
      </Loaded>
    </Section>
  );
}

function Past() {
  const [now] = useState(() => Date.now());
  const [years, setYears] = useState(1);
  const events = useEvents({ from: new Date(now - years * 365 * DAY).toISOString(), to: new Date(now).toISOString() });
  return (
    <Section title="Past events" about={years === 1 ? "The last 12 months, newest first." : `The last ${years} years, newest first.`}>
      <Loaded query={events}>
        {(all) => {
          const over = all.filter((e) => Date.parse(e.endsAt) <= now).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
          return over.length === 0 ? <Empty>No events in this time.</Empty> : <ByTeam events={over}>{(some) => <EventRows events={some} dated />}</ByTeam>;
        }}
      </Loaded>
      {events.data && <Button variant="outline" onClick={() => setYears(years + 1)}>Show an earlier year</Button>}
    </Section>
  );
}

function Calendar() {
  const { organization } = useOrganization();
  const { timezone } = organization;
  const today = todayIn(timezone);
  const [month, setMonth] = useState(monthStart(today));
  const next = monthStart(month, 1);
  const events = useEvents({ from: new Date(Date.parse(toUtc(`${month}T00:00`, timezone)) - LONGEST).toISOString(), to: toUtc(`${next}T00:00`, timezone) });
  const inMonth = events.data?.filter((e) => dayIn(e.endsAt, timezone) >= month);
  const name = new Date(`${month}T00:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  const steps = (
    <div className="flex gap-1">
      <Button variant="outline" size="icon-sm" aria-label="Month before" onClick={() => setMonth(monthStart(month, -1))}><ChevronLeft aria-hidden /></Button>
      <Button variant="outline" size="sm" disabled={month === monthStart(today)} onClick={() => setMonth(monthStart(today))}>Today</Button>
      <Button variant="outline" size="icon-sm" aria-label="Month after" onClick={() => setMonth(next)}><ChevronRight aria-hidden /></Button>
    </div>
  );
  return (
    <Section title={name} action={steps}>
      <ByTeam events={inMonth ?? []}>
        {(some) => (
          <>
            {/* The grid stays while another month loads, so the page does not jump. */}
            <div className="space-y-4 max-md:hidden" aria-busy={events.isPending}>
              {events.error && <><Failure error={events.error} /><Retry query={events} /></>}
              <MonthGrid month={month} name={name} today={today} events={some} />
            </div>
            <div className="space-y-6 md:hidden">
              <Loaded query={{ ...events, data: inMonth }} empty="Nothing is planned in this month.">{() => <Days events={some} />}</Loaded>
            </div>
          </>
        )}
      </ByTeam>
      <Add />
    </Section>
  );
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function MonthGrid({ month, name, today, events }: { month: string; name: string; today: string; events: ClubEvent[] }) {
  const { organization } = useOrganization();
  const { timezone } = organization;
  const first = Date.parse(month);
  const before = new Date(first).getUTCDay();
  const length = (Date.parse(monthStart(month, 1)) - first) / DAY;
  const weeks = Array.from({ length: Math.ceil((before + length) / 7) }, (_, w) => WEEKDAYS.map((_, d) => new Date(first + (w * 7 + d - before) * DAY).toISOString().slice(0, 10)));
  // Something that takes several days stands on each of them.
  const on = (day: string) => events.filter((e) => dayIn(e.startsAt, timezone) <= day && day <= dayIn(e.endsAt, timezone));
  return (
    <table aria-label={name} className="w-full table-fixed border-collapse text-xs">
      <thead>
        <tr>{WEEKDAYS.map((d) => <th key={d} scope="col" className="text-muted-foreground pb-2 text-left font-medium"><span aria-hidden>{d.slice(0, 3)}</span><span className="sr-only">{d}</span></th>)}</tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]}>
            {week.map((day) => {
              const inside = day.startsWith(month.slice(0, 7));
              return (
                <td key={day} className={cn("h-24 border p-1.5 align-top", !inside && "bg-accent/40")}>
                  {inside && (
                    <>
                      <span aria-current={day === today ? "date" : undefined} className={cn("inline-grid size-6 place-items-center rounded-full tabular-nums", day === today ? "bg-primary text-primary-foreground font-semibold" : "text-muted-foreground")}>{Number(day.slice(8))}</span>
                      <ul className="mt-1 space-y-1">
                        {on(day).map((e) => (
                          <li key={e.id}>
                            <Link
                              href={`/organizations/${organization.id}/events/${e.id}`} prefetch={false} title={`${e.title}, ${EVENT_KIND[e.kind]}`}
                              className={cn("bg-secondary text-secondary-foreground hover:bg-secondary/70 block truncate rounded px-1.5 py-1", e.cancelled && "line-through opacity-70")}
                            >
                              {dayIn(e.startsAt, timezone) === day && <span className="tabular-nums">{formatClock(e.startsAt, timezone)} </span>}{e.title}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
