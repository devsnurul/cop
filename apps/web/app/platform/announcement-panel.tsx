"use client";

import { announcementSchema, createdSchema } from "@cop/contracts";
import { z } from "zod";
import { SaveForm } from "@/components/app-ui";
import { PanelButton } from "@/components/panel";
import { callApi } from "@/lib/api";

const form = announcementSchema.extend({ startsAt: z.string(), endsAt: z.string().min(1, "Choose when it ends.") });
/** The field gives local time without a zone, and the API wants an exact moment. */
const moment = (local: string) => new Date(local).toISOString();

/** For everyone, or only for the members of one organization. */
export function AnnouncementPanel({ organization }: { organization?: { id: string; name: string } }) {
  return (
    <PanelButton label={organization ? "Send an announcement" : "New announcement"} title={organization ? `Announcement for ${organization.name}` : "New announcement"} variant={organization ? "outline" : "default"}>
      <p className="text-sm">It shows at the top of every page for {organization ? `the active members of ${organization.name}` : "everyone who signs in"}, until it ends or they close it.</p>
      <SaveForm
        schema={form}
        submitLabel="Publish"
        done="Published."
        fields={[
          { name: "title", label: "Title" },
          { name: "body", label: "Message", multiline: true },
          { name: "startsAt", label: "Starts", type: "datetime-local", hint: "Leave empty to start now." },
          { name: "endsAt", label: "Ends", type: "datetime-local" },
        ]}
        onSubmit={({ startsAt, endsAt, ...values }) =>
          callApi("POST", "/platform/announcements", createdSchema, { ...values, organizationId: organization?.id ?? null, endsAt: moment(endsAt), ...(startsAt ? { startsAt: moment(startsAt) } : {}) })}
      />
    </PanelButton>
  );
}
