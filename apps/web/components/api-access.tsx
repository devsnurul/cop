"use client";

import { apiKeyCreatedSchema, apiKeyInputSchema, apiKeySchema, apiScopeSchema, connectedAppSchema, doneSchema, type ApiKey, type ApiScope } from "@cop/contracts";
import { KeyRound } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Disclosure, formatDate, Loaded, Section, useSave } from "@/components/app-ui";
import { CopyButton } from "@/components/copy-button";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton, useClosePanel } from "@/components/panel";
import { SimpleForm } from "@/components/simple-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table } from "@/components/ui/data";
import { callApi } from "@/lib/api";

export const SCOPES: Record<ApiScope, { label: string; about: string }> = {
  read: { label: "Read only", about: "sees what you may see, and changes nothing." },
  draft: { label: "Read and prepare requests", about: "can also ask for a contribution, withdrawal or expense. Someone else must still approve each one." },
};
const DAY = 86_400_000;
const lastUsed = (at: string | null) => (at ? formatDate(at) : "Never");

/** API keys and connected AI apps of the organization around it. */
export function ApiAccess() {
  return (
    <>
      <Help />
      <Apps />
      <Keys />
    </>
  );
}

function Example({ label, text }: { label: string; text: string }) {
  return (
    <div className="space-y-2">
      <pre tabIndex={0} aria-label={label} className="bg-background overflow-x-auto rounded-lg border p-3 font-mono text-sm">{text}</pre>
      <CopyButton text={text} label={`Copy ${label.toLowerCase()}`} />
    </div>
  );
}

function Help() {
  // This part shows only after the organization has loaded, so there is always a browser here.
  const address = `${window.location.origin}/api/v1/mcp`;
  return (
    <Section title="Connect an AI tool" about="Ask Claude or ChatGPT about your funds, payments and reports. It can never approve anything, move money, or change people or roles.">
      <div className="space-y-2">
        <h3 className="font-medium">Claude.ai or ChatGPT</h3>
        <p className="text-sm">Add a custom connector with this address. You then sign in here, and choose the organization and what the app may do. No key is needed.</p>
        <Example label="Address" text={address} />
      </div>
      <div className="space-y-2">
        <h3 className="font-medium">Claude Code</h3>
        <p className="text-sm">Create a key below, put it in place of YOUR_KEY, and run this once.</p>
        <Example label="Command" text={`claude mcp add --transport http joint-venture ${address} --header "Authorization: Bearer YOUR_KEY"`} />
      </div>
      <p className="text-muted-foreground text-sm">What the tool reads is sent to the company that runs it. Names and notes were typed by people, and could mislead an AI. So prefer read only, and check what it prepared before anyone approves it.</p>
    </Section>
  );
}

function Apps() {
  const { organization } = useOrganization();
  const apps = useOrgQuery("/connected-apps", z.array(connectedAppSchema));
  return (
    <Section title="Connected apps" about="Each app chose its own name, and nobody checked it.">
      <Loaded query={apps} empty="No app is connected.">
        {(list) => (
          <Table
            text
            head={["App", "It can", "Connected by", "Last used", "Ends", ""]}
            keys={list.map((a) => a.id)}
            rows={list.map((a) => [
              <bdi key="name" className="break-words">{a.appName}</bdi>, SCOPES[a.scope].label, a.mine ? "You" : a.ownerName, lastUsed(a.lastUsedAt), formatDate(a.expiresAt),
              <ActionButton key="stop" label="Disconnect" about={`${a.appName}, connected by ${a.mine ? "you" : a.ownerName}`} confirm="It loses access at once. To use it again, it must be connected again." run={() => callApi("POST", `/organizations/${organization.id}/connected-apps/${a.id}/revoke`, doneSchema)} />,
            ])}
          />
        )}
      </Loaded>
    </Section>
  );
}

function Keys() {
  const keys = useOrgQuery("/api-keys", z.array(apiKeySchema));
  return (
    <Section title="API keys" about="For scripts and Claude Code. A key works only in this organization, and does no more than its owner may do." action={<PanelButton label="Create a key" icon={KeyRound}><Create /></PanelButton>}>
      <Loaded query={keys} empty="No keys yet.">
        {(list) => {
          const active = list.filter((k) => k.status === "active");
          const old = list.filter((k) => k.status !== "active");
          return (
            <>
              {active.length > 0 ? <KeyTable list={active} /> : <p className="text-muted-foreground text-sm">No key works now.</p>}
              {old.length > 0 && <Disclosure label={`Stopped and ended keys (${old.length})`}><KeyTable list={old} /></Disclosure>}
            </>
          );
        }}
      </Loaded>
    </Section>
  );
}

function KeyTable({ list }: { list: ApiKey[] }) {
  const { organization } = useOrganization();
  return (
    <Table
      text
      head={["Key", "It can", "Made by", "Last used", "Ends", ""]}
      keys={list.map((k) => k.id)}
      rows={list.map((k) => [
        <span key="name" className="break-words">{k.name} <code className="text-muted-foreground font-mono text-xs whitespace-nowrap">{k.prefix}…</code></span>,
        SCOPES[k.scope].label, k.mine ? "You" : k.ownerName, lastUsed(k.lastUsedAt), formatDate(k.expiresAt),
        k.status === "active" ? (
          <ActionButton key="stop" label="Stop" about={`key ${k.name}, made by ${k.mine ? "you" : k.ownerName}`} confirm="Everything that uses this key stops working at once. This can't be undone." run={() => callApi("POST", `/organizations/${organization.id}/api-keys/${k.id}/revoke`, doneSchema)} />
        ) : <Badge key="status" variant="outline">{k.status === "revoked" ? "Stopped" : "Ended"}</Badge>,
      ])}
    />
  );
}

const form = z.object({ name: apiKeyInputSchema.shape.name, scope: apiScopeSchema, days: z.enum(["30", "90", "180", "365"]) });

function Create() {
  const { organization } = useOrganization();
  const save = useSave();
  const close = useClosePanel();
  const [key, setKey] = useState<string>();
  if (key) {
    return (
      <div className="space-y-4">
        <p role="status" className="font-medium">Your key is ready. Copy it now, because it is shown only once.</p>
        <p className="bg-background rounded-lg border p-3 font-mono text-sm break-all select-all">{key}</p>
        <CopyButton text={key} label="Copy key" />
        <Alert>
          <AlertDescription>Treat it like a password. Whoever has it can read what you may see here. Don&apos;t send it to anyone, and don&apos;t put it in an app you share or in Git. If it leaks, stop it under API keys.</AlertDescription>
        </Alert>
        <Button onClick={close}>I saved it</Button>
      </div>
    );
  }
  return (
    <SimpleForm
      schema={form}
      submitLabel="Create key"
      fields={[
        { name: "name", label: "Name", hint: "What it is for, such as Claude Code on my laptop." },
        { name: "scope", label: "What it may do", options: apiScopeSchema.options.map((s) => ({ value: s, label: SCOPES[s].label })), hint: `${SCOPES.draft.label}: ${SCOPES.draft.about}` },
        { name: "days", label: "Ends after", value: "90", options: [{ value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "180", label: "180 days" }, { value: "365", label: "1 year" }] },
      ]}
      onSubmit={async ({ name, scope, days }) => {
        // A minute less, because the API refuses more than a year and clocks differ.
        const expiresAt = new Date(Date.now() + Number(days) * DAY - 60_000).toISOString();
        const created = await save(() => callApi("POST", `/organizations/${organization.id}/api-keys`, apiKeyCreatedSchema, { name, scope, expiresAt }));
        setKey(created.key);
      }}
    />
  );
}
