"use client";

import { doneSchema, platformAnnouncementSchema } from "@cop/contracts";
import { ActionButton, formatDate, Pages, Section, usePages } from "@/components/app-ui";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";
import { AnnouncementPanel } from "../announcement-panel";

const stateOf = (a: { startsAt: string; endsAt: string }) => (Date.parse(a.endsAt) <= Date.now() ? "ended" : Date.parse(a.startsAt) > Date.now() ? "planned" : "live");
const STATES = { live: ["success", "Showing now"], planned: ["warning", "Planned"], ended: ["outline", "Ended"] } as const;

export default function Page() {
  const announcements = usePages("/platform/announcements", platformAnnouncementSchema);
  return (
    <Section title="All announcements" about="To tell only one organization something, open it under Organizations." action={<AnnouncementPanel />}>
      <Pages query={announcements} empty="No announcements yet. Use one for planned maintenance or a new feature.">
        {(list) => (
          <ul className="divide-y">
            {list.map((a) => {
              const state = stateOf(a);
              return (
                <li key={a.id} className="space-y-2 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-medium break-words">{a.title}</h3>
                    <Badge variant={STATES[state][0]}>{STATES[state][1]}</Badge>
                  </div>
                  <p className="text-sm break-words whitespace-pre-wrap">{a.body}</p>
                  <p className="text-muted-foreground text-sm">For {a.organizationName ?? "everyone"}, {formatDate(a.startsAt)} to {formatDate(a.endsAt)}. By {a.createdByName}.</p>
                  {state !== "ended" && <ActionButton label="End now" about={a.title} confirm="Stop showing this to everyone now?" run={() => callApi("POST", `/platform/announcements/${a.id}/end`, doneSchema)} />}
                </li>
              );
            })}
          </ul>
        )}
      </Pages>
    </Section>
  );
}
