"use client";

import { doneSchema, invitationCreatedSchema, invitationSchema, roleSchema, type Invitation } from "@cop/contracts";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, formatDate, Loaded, Section, useSave } from "@/components/app-ui";
import { CopyButton } from "@/components/copy-button";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { SimpleForm } from "@/components/simple-form";
import { Badge } from "@/components/ui/badge";
import { Table } from "@/components/ui/data";
import { callApi } from "@/lib/api";

const DAY = 86_400_000;
const form = z.object({
  roleId: z.string(),
  maxUses: z.string().regex(/^[1-9]\d{0,2}$/, "Enter 1 to 500.").refine((n) => Number(n) <= 500, "Enter 1 to 500."),
  days: z.enum(["1", "7", "30"]),
});

export function InvitePanel() {
  return <PanelButton label="Invite people" icon={UserPlus} variant="default"><Invite /></PanelButton>;
}

function Invite() {
  const { organization, can } = useOrganization();
  const save = useSave();
  const roles = useOrgQuery("/permissions/roles", z.array(roleSchema), can("role.read") && can("role.manage"));
  const [link, setLink] = useState<string>();
  if (link) {
    return (
      <div className="space-y-4">
        <p className="font-medium">Your link is ready. Copy it now, because it is shown only once.</p>
        <p className="bg-background rounded-lg border p-3 font-mono text-sm break-all select-all">{link}</p>
        <CopyButton text={link} label="Copy link" />
        <p className="text-muted-foreground text-sm">Send it only to the people you mean. Anyone who has it can join until it is used up or ends, and you can stop it under Invitations.</p>
      </div>
    );
  }
  if (can("role.manage") && roles.isLoading) return <Loaded query={roles}>{() => null}</Loaded>;
  return (
    <>
      <p className="text-sm">Whoever opens the link signs in and joins at once, without an application.</p>
      <SimpleForm
        schema={form}
        submitLabel="Create link"
        fields={[
          {
            name: "roleId", label: "Role", options: [{ value: "", label: "No role yet" }, ...(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))],
            hint: roles.data ? "Everyone who joins with this link gets it. Without a role, people see almost nothing until you give them one." : "Someone who manages roles must give them one after they join.",
          },
          { name: "maxUses", label: "How many people can use it", numeric: true, value: "1" },
          { name: "days", label: "Ends after", value: "7", options: [{ value: "1", label: "1 day" }, { value: "7", label: "7 days" }, { value: "30", label: "30 days" }] },
        ]}
        onSubmit={async (values) => {
          // A minute less, because the API refuses more than 30 days and clocks differ.
          const expiresAt = new Date(Date.now() + Number(values.days) * DAY - 60_000).toISOString();
          const { url } = await save(() => callApi("POST", `/organizations/${organization.id}/invitations`, invitationCreatedSchema, { roleId: values.roleId || null, maxUses: Number(values.maxUses), expiresAt }));
          setLink(url);
        }}
      />
    </>
  );
}

const STATUS: Record<Invitation["status"], ["success" | "outline", string]> = { active: ["success", "Open"], used: ["outline", "Used up"], expired: ["outline", "Ended"], revoked: ["outline", "Stopped"] };

export function Invitations() {
  const { organization, can } = useOrganization();
  const invitations = useOrgQuery("/invitations", z.array(invitationSchema));
  const manage = can("application.approve");
  return (
    <Section title="Invitation links" about="A link works only while the person who made it is a member and may invite people." action={manage ? <InvitePanel /> : undefined}>
      <Loaded query={invitations} empty="No links yet. A link lets someone join without an application.">
        {(list) => (
          <Table
            text
            head={["Role", "Used", "Made by", "Ends", "Status", ""]}
            keys={list.map((i) => i.id)}
            rows={list.map((i) => [
              i.roleName ?? "No role", `${i.uses} of ${i.maxUses}`, i.createdByName, formatDate(i.expiresAt), <Badge key="status" variant={STATUS[i.status][0]}>{STATUS[i.status][1]}</Badge>,
              manage && i.status === "active" ? (
                <ActionButton key="stop" label="Stop" about={`link for ${i.roleName ?? "no role"}, made by ${i.createdByName}`} confirm="Nobody can join with it any more." run={() => callApi("POST", `/organizations/${organization.id}/invitations/${i.id}/revoke`, doneSchema)} />
              ) : null,
            ])}
          />
        )}
      </Loaded>
    </Section>
  );
}
