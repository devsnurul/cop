"use client";

import { auditEventSchema } from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { Disclosure, formatDate, Loaded, Section } from "@/components/app-ui";
import { BOX } from "@/components/finance";
import { useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const words = (code: string) => code.replaceAll(/[._]/g, " ");

export default function Page() {
  const [action, setAction] = useState("");
  const [before, setBefore] = useState("");
  const events = useOrgQuery(`/audit-logs?${new URLSearchParams({ ...(action && { action }), ...(before && { before }) }).toString()}`, z.array(auditEventSchema));
  return (
    <Section title="Audit log">
      <p className="text-muted-foreground text-sm">Nobody can change or delete these records.</p>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Show
        <select className={BOX} value={action} onChange={(e) => { setAction(e.target.value); setBefore(""); }}>
          <option value="">Everything</option>
          {["approval", "application", "role", "grant", "shareholder", "document", "fund", "investment", "period", "statement", "report", "organization"].map((a) => <option key={a} value={a}>{a[0]?.toUpperCase()}{a.slice(1)}</option>)}
        </select>
      </label>
      <Loaded query={events} empty="Nothing here.">
        {(list) => (
          <>
            <ul className="divide-y">
              {list.map((e) => (
                <li key={e.id} className="space-y-2 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span><strong className="font-medium">{words(e.action)}</strong> by {e.actorName ?? "the system"}</span>
                    <span className="text-muted-foreground flex items-center gap-2">{e.result === "denied" && <Badge variant="destructive">Refused</Badge>}{formatDate(e.at)}</span>
                  </div>
                  <Disclosure label="Details">
                    <pre className="overflow-x-auto text-xs whitespace-pre-wrap break-all">{JSON.stringify({ type: e.resourceType, id: e.resourceId, ...e.metadata }, null, 2)}</pre>
                  </Disclosure>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              {before && <Button size="sm" variant="outline" onClick={() => setBefore("")}>Newest</Button>}
              {list.length === 100 && <Button size="sm" variant="outline" onClick={() => setBefore(list.at(-1)?.at ?? "")}>Older</Button>}
            </div>
          </>
        )}
      </Loaded>
    </Section>
  );
}
