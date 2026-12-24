"use client";

import { platformAuditEventSchema } from "@cop/contracts";
import { X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Pages, Section, usePages } from "@/components/app-ui";
import { AuditEvents } from "@/components/audit";
import { Filters, Pick } from "@/components/filters";
import { queryOf } from "@/components/platform";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const ACTIONS = [
  { value: "", label: "Everything" }, { value: "platform.", label: "By administrators" }, { value: "organization.", label: "Organizations suspended or activated" },
  { value: "auth.", label: "Accounts, all" }, { value: "auth.signed_in", label: "Sign-ins" }, { value: "auth.mfa", label: "2FA" }, { value: "auth.recovery", label: "2FA resets and recovery codes" },
];

export default function Page() {
  const link = useSearchParams();
  const actorId = link.get("actor") ?? "";
  const organizationId = link.get("organization") ?? "";
  const [filters, setFilters] = useState({ action: "", result: "", from: "", to: "" });
  // Days in the reader's own timezone, with the last day included.
  const at = (day: string, time: string) => (day ? new Date(`${day}T${time}`).toISOString() : "");
  const events = usePages(
    `/platform/audit-logs?${queryOf({ actorId, organizationId, action: filters.action, result: filters.result, from: at(filters.from, "00:00:00"), to: at(filters.to, "23:59:59.999") })}`,
    platformAuditEventSchema,
  );
  return (
    <Section title="Events" about="Nobody can change or delete these records. What happens inside an organization is left out.">
      <Filters>
        <Pick label="What" value={filters.action} onChange={(action) => setFilters({ ...filters, action })} options={ACTIONS} />
        <Pick label="Result" value={filters.result} onChange={(result) => setFilters({ ...filters, result })} options={[{ value: "", label: "All" }, { value: "ok", label: "Done" }, { value: "denied", label: "Refused" }]} />
        {(["from", "to"] as const).map((name) => (
          <label key={name} className="text-muted-foreground grid gap-1 text-xs">
            {name === "from" ? "From" : "To"}
            <Input type="date" className="text-foreground h-9 text-sm" value={filters[name]} onChange={(e) => setFilters({ ...filters, [name]: e.target.value })} />
          </label>
        ))}
      </Filters>
      {(actorId || organizationId) && (
        <Button asChild variant="secondary" size="sm"><Link href="/platform/audit">Only one {actorId ? "person" : "organization"}: {(actorId ? events.data?.[0]?.actorName : events.data?.[0]?.organizationName) ?? "no events"} <X aria-hidden /><span className="sr-only">Show all</span></Link></Button>
      )}
      <Pages query={events} empty="Nothing matches.">{(list) => <AuditEvents events={list} />}</Pages>
    </Section>
  );
}
