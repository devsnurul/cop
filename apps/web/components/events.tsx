"use client";

import { clubEventSchema, createdSchema, doneSchema, EVENT_KINDS, localIn, teamSchema, toUtc, type ClubEvent } from "@cop/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Pencil } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { Loaded, SaveForm } from "@/components/app-ui";
import { Pick } from "@/components/filters";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { ApiFailure, callApi, codeOf, retry } from "@/lib/api";
import { dayIn, formatClock, formatDay, todayIn } from "@/lib/dates";

type Kind = ClubEvent["kind"];
export const EVENT_KIND: Record<Kind, string> = { practice: "Practice", match: "Match", meeting: "Meeting", social: "Social event", other: "Other" };
export const REPLY = {
  yes: { label: "Going", variant: "success" },
  maybe: { label: "Maybe", variant: "warning" },
  no: { label: "Not going", variant: "outline" },
} as const;
export const PLACE = { home: "Home", away: "Away", neutral: "Neutral ground" } as const;

/** The most events in one answer of the API, the oldest first. */
const AT_ONCE = 200;
const eventList = z.array(clubEventSchema);
/** Every event that starts in this time. After a full answer it asks for the rest. */
export function useEvents({ from, to, teamId }: { from: string; to?: string; teamId?: string }) {
  const { organization } = useOrganization();
  return useQuery({
    queryKey: ["organization", organization.id, "events", from, to, teamId],
    queryFn: async () => {
      const found = new Map<string, ClubEvent>();
      for (let start = from; ; ) {
        const query = new URLSearchParams({ from: start, ...(to ? { to } : {}), ...(teamId ? { teamId } : {}) });
        const part = await callApi("GET", `/organizations/${organization.id}/events?${query.toString()}`, eventList);
        const before = found.size;
        for (const event of part) found.set(event.id, event);
        const last = part.at(-1);
        if (!last || part.length < AT_ONCE || found.size === before) return [...found.values()];
        start = last.startsAt;
      }
    },
    retry,
  });
}

/** When someone else changed the event at the same moment, nothing was saved. Then the page loads their version. */
export function useEventChange() {
  const queries = useQueryClient();
  return async <T,>(action: () => Promise<T>): Promise<T> => {
    try {
      return await action();
    } catch (error) {
      if (codeOf(error) !== "EVENT_CHANGED") throw error;
      await queries.invalidateQueries();
      throw new ApiFailure("EVENT_CHANGED", "Someone else changed this event at the same time, so nothing was saved. The page now shows their version. Look at it, then try again.");
    }
  };
}

/** Null until the score is written down. */
export function outcome(match: ClubEvent["match"]) {
  if (!match || match.ourScore === null || match.theirScore === null) return null;
  const { ourScore: ours, theirScore: theirs } = match;
  const result = ours > theirs ? ({ label: "Won", variant: "success" } as const) : ours < theirs ? ({ label: "Lost", variant: "destructive" } as const) : ({ label: "Draw", variant: "outline" } as const);
  return { ...result, score: `${ours}–${theirs}` };
}

/** `dated` is for a list without a heading for each day. */
export function EventRows({ events, dated = false }: { events: ClubEvent[]; dated?: boolean }) {
  const { organization } = useOrganization();
  return (
    <ul className="divide-y">
      {events.map((e) => {
        const result = outcome(e.match);
        const about = [EVENT_KIND[e.kind], e.match && `against ${e.match.opponent}`, e.teamName, e.location].filter(Boolean).join(", ");
        return (
          <li key={e.id} className="hover:bg-accent relative -mx-2 flex items-start gap-3 rounded-md px-2 py-3 transition-colors sm:gap-4">
            <p className={`text-muted-foreground shrink-0 pt-px text-sm tabular-nums ${dated ? "w-24" : "w-18"}`}>
              {dated && <span className="text-foreground block font-medium">{formatDay(dayIn(e.startsAt, organization.timezone))}</span>}
              {formatClock(e.startsAt, organization.timezone)}
            </p>
            <div className="min-w-0 flex-1 space-y-1">
              <Link href={`/organizations/${organization.id}/events/${e.id}`} prefetch={false} className={`block font-medium break-words after:absolute after:inset-0 ${e.cancelled ? "line-through" : ""}`}>{e.title}</Link>
              <p className="text-muted-foreground text-sm break-words">{about}</p>
              <p className="flex flex-wrap gap-1.5 empty:hidden">
                {e.cancelled && <Badge variant="destructive">Cancelled</Badge>}
                {result && <Badge variant={result.variant} className="tabular-nums">{result.label} {result.score}</Badge>}
                {!e.cancelled && e.myReply && <Badge variant={REPLY[e.myReply].variant}>You: {REPLY[e.myReply].label.toLowerCase()}</Badge>}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const clock = z.string().regex(/^\d{2}:\d{2}$/, "Choose a time.");
const eventForm = z.object({
  title: z.string().trim().min(2, "Enter at least 2 characters."), teamId: z.string(), day: z.iso.date("Choose a date."), from: clock, to: clock,
  lastDay: z.union([z.literal(""), z.iso.date("Choose a date.")]), location: z.string(), description: z.string(),
  opponent: z.string().trim(), place: z.enum(["home", "away", "neutral"]), competition: z.string(), weeks: z.string(),
}).refine((v) => `${v.lastDay || v.day}T${v.to}` > `${v.day}T${v.from}`, { path: ["to"], message: "The end must be after the start. If it ends on another day, fill in the last day." });
const matchForm = eventForm
  .refine((v) => v.teamId !== "", { path: ["teamId"], message: "Choose the team that plays." })
  .refine((v) => v.opponent.length >= 2, { path: ["opponent"], message: "Enter the other team's name." });

const WEEKS = Array.from({ length: 52 }, (_, i) => ({ value: String(i + 1), label: i === 0 ? "No, just once" : `For ${i + 1} weeks` }));
const lastDate = (day: string, weeks: string) => formatDay(new Date(Date.parse(day) + (Number(weeks) - 1) * 7 * 86_400_000).toISOString().slice(0, 10));

/** Adds an event, or changes the one that is given. */
export function EventPanel({ event }: { event?: ClubEvent }) {
  return (
    <PanelButton label={event ? "Edit" : "Add an event"} title={event ? "Edit the event" : "Add an event"} icon={event ? Pencil : CalendarPlus} variant={event ? "outline" : "default"}>
      <EventForm event={event} />
    </PanelButton>
  );
}

function EventForm({ event: e }: { event: ClubEvent | undefined }) {
  const { organization, can } = useOrganization();
  const { timezone, features } = organization;
  const change = useEventChange();
  const [kind, setKind] = useState<Kind>(e?.kind ?? (features.includes("teams") ? "practice" : "meeting"));
  const withTeams = features.includes("teams") && can("team.read");
  const teams = useOrgQuery("/teams", z.array(teamSchema), withTeams);
  const start = e ? localIn(e.startsAt, timezone) : `${todayIn(timezone)}T18:00`;
  const end = e ? localIn(e.endsAt, timezone) : `${todayIn(timezone)}T19:30`;
  const form = (list: { id: string; name: string }[]) => {
    const choices = e?.teamId && !list.some((t) => t.id === e.teamId) ? [...list, { id: e.teamId, name: e.teamName ?? "Its team" }] : list;
    const isMatch = kind === "match";
    return (
      <SaveForm
        schema={isMatch ? matchForm : eventForm}
        submitLabel={e ? "Save" : "Add"}
        done={e ? "Saved." : "The event is in the calendar."}
        // The fields of a match come and go with the kind, so their first values are always there.
        hidden={{ teamId: e?.teamId ?? "", opponent: e?.match?.opponent ?? "", place: e?.match?.place ?? "home", competition: e?.match?.competition ?? "", weeks: "1" }}
        summary={(v) => !e && !isMatch && v.weeks !== "1" && v.day && `This adds ${v.weeks} events. The last one is on ${lastDate(v.day, v.weeks)}. You can change or cancel each one on its own.`}
        fields={[
          { name: "title", label: "Title", value: e?.title ?? "", hint: isMatch ? "Such as League match, round 3." : "Such as Evening practice." },
          ...(choices.length > 0 ? [{ name: "teamId" as const, label: "Team", value: e?.teamId ?? "", options: [{ value: "", label: isMatch ? "Choose…" : "Everyone" }, ...choices.map((t) => ({ value: t.id, label: t.name }))] }] : []),
          ...(isMatch
            ? [
                { name: "opponent" as const, label: "Playing against", value: e?.match?.opponent ?? "" },
                { name: "place" as const, label: "Home or away", value: e?.match?.place ?? "home", options: Object.entries(PLACE).map(([value, label]) => ({ value, label })) },
                { name: "competition" as const, label: "Competition, if any", value: e?.match?.competition ?? "" },
              ]
            : []),
          { name: "day", label: "Date", type: "date", value: start.slice(0, 10) },
          { name: "from", label: "Starts at", type: "time", value: start.slice(11) },
          { name: "to", label: "Ends at", type: "time", value: end.slice(11), hint: `Times are for ${timezone.replaceAll("_", " ")}.` },
          { name: "lastDay", label: "Last day, if it ends on another day", type: "date", value: start.slice(0, 10) === end.slice(0, 10) ? "" : end.slice(0, 10) },
          ...(e || isMatch ? [] : [{ name: "weeks" as const, label: "Repeat every week", options: WEEKS }]),
          { name: "location", label: "Place", value: e?.location ?? "" },
          { name: "description", label: "Notes", multiline: true, value: e?.description ?? "" },
        ]}
        onSubmit={async (v) => {
          const weeks = isMatch ? 1 : Number(v.weeks);
          const body = {
            title: v.title, kind, startsAt: toUtc(`${v.day}T${v.from}`, timezone), endsAt: toUtc(`${v.lastDay || v.day}T${v.to}`, timezone), location: v.location, description: v.description,
            teamId: v.teamId || null, match: isMatch ? { opponent: v.opponent, place: v.place, competition: v.competition } : null,
          };
          const path = `/organizations/${organization.id}/events`;
          if (e) return change(() => callApi("PUT", `${path}/${e.id}`, doneSchema, body));
          const first = await callApi("POST", path, createdSchema, { ...body, weeks });
          return weeks > 1 ? `${weeks} events are in the calendar.` : first;
        }}
      />
    );
  };
  return (
    <>
      <Pick label="Kind" value={kind} onChange={(value) => setKind(value as Kind)} options={EVENT_KINDS.filter((k) => k !== "match" || withTeams || e?.kind === "match").map((value) => ({ value, label: EVENT_KIND[value] }))} />
      {withTeams ? (
        <Loaded query={teams}>
          {(list) => (
            <>
              {kind === "match" && list.length === 0 && <p className="text-sm">A match needs a team. <Link href={`/organizations/${organization.id}/teams`} prefetch={false} className="text-primary font-medium underline-offset-4 hover:underline">Add a team first</Link>.</p>}
              {form(list.filter((t) => t.active))}
            </>
          )}
        </Loaded>
      ) : form([])}
    </>
  );
}
