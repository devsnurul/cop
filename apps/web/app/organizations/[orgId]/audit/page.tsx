"use client";

import { auditEventSchema } from "@cop/contracts";
import { useInfiniteQuery, keepPreviousData } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { Pages, Section } from "@/components/app-ui";
import { AuditEvents } from "@/components/audit";
import { Filters, Pick } from "@/components/filters";
import { useOrganization } from "@/components/organization";
import { Input } from "@/components/ui/input";
import { callApi, retry } from "@/lib/api";

const PAGE = 100;
const ACTIONS = [
  { value: "", label: "Everything" }, { value: "approval", label: "Approvals" }, { value: "member", label: "Members" }, { value: "invitation", label: "Invitations" }, { value: "application", label: "Applications" }, { value: "role", label: "Roles" },
  { value: "grant", label: "Single permissions" }, { value: "shareholder", label: "Shareholders" }, { value: "document", label: "Documents" }, { value: "fund", label: "Funds" }, { value: "investment", label: "Investments" },
  { value: "period", label: "Accounting periods" }, { value: "statement", label: "Bank matching" }, { value: "report", label: "Exported reports" }, { value: "api_key", label: "API keys" }, { value: "connected_app", label: "Connected apps" }, { value: "organization", label: "Organization" },
];

export default function Page() {
  const { organization } = useOrganization();
  const [action, setAction] = useState("");
  const [day, setDay] = useState("");
  // The end of that day, for the person who is looking.
  const start = day ? new Date(`${day}T23:59:59.999`).toISOString() : "";
  const events = useInfiniteQuery({
    queryKey: ["organization", organization.id, "audit", action, start],
    queryFn: ({ pageParam }) => callApi("GET", `/organizations/${organization.id}/audit-logs?${new URLSearchParams({ ...(action && { action }), ...(pageParam && { before: pageParam }) }).toString()}`, z.array(auditEventSchema)),
    initialPageParam: start,
    // This list has no cursor: the next page starts before the last event of this one.
    getNextPageParam: (page) => (page.length === PAGE ? page.at(-1)?.at : undefined),
    select: (data) => data.pages.flat(),
    placeholderData: keepPreviousData,
    retry,
  });
  return (
    <Section title="Events" about="Nobody can change or delete these records.">
      <Filters>
        <Pick label="What" value={action} onChange={setAction} options={ACTIONS} />
        <label className="text-muted-foreground grid gap-1 text-xs">
          Up to this day
          <Input type="date" className="text-foreground h-9 text-sm" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
      </Filters>
      <Pages query={events} empty="Nothing matches.">{(list) => <AuditEvents events={list} />}</Pages>
    </Section>
  );
}
