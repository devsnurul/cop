"use client";

import { createdSchema, doneSchema, memberAccessSchema, memberSchema, PERMISSIONS, roleSchema, type Member } from "@cop/contracts";
import { z } from "zod";
import { ActionButton, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { useItemTitle, useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";
import { MEMBER_STATUS } from "@/lib/member-status";
import { permissionName } from "@/lib/permission-names";
import { useIds } from "@/lib/path";

const days = z.string().regex(/^(\d{1,3})?$/, "Enter a number of days, or leave it empty.");
const newRole = z.object({ roleId: z.string().min(1, "Choose a role."), days });
const newGrant = z.object({ permission: z.string(), effect: z.string(), days, reason: z.string().trim().min(3, "Give a reason.") });
const expiry = (value: string) => (Number(value) > 0 ? new Date(Date.now() + Number(value) * 86_400_000).toISOString() : null);
const until = (time: number | null) => (time ? `Until ${formatDate(new Date(time).toISOString())}` : "No end date");
const daysField = { name: "days", label: "Ends after how many days", numeric: true, hint: "Leave empty for no end." } as const;

export default function Page() {
  const { itemId: membershipId } = useIds();
  const { organization, can } = useOrganization();
  const members = useOrgQuery("/memberships", z.array(memberSchema), can("member.read"));
  const member = members.data?.find((m) => m.id === membershipId);
  useItemTitle(member?.name);
  if (members.isSuccess && !member) return <p>This person is not in the organization.</p>;
  const self = membershipId === organization.myMembershipId;
  return (
    <>
      {member && <Membership member={member} self={self} />}
      {can("role.read") && <Access membershipId={membershipId} manage={can("role.manage") && !self && member?.status !== "ended"} />}
      {self && can("role.manage") && <p className="text-muted-foreground text-sm">You can&apos;t change your own access. Someone else has to do it.</p>}
    </>
  );
}

function Membership({ member: m, self }: { member: Member; self: boolean }) {
  const { organization, can } = useOrganization();
  const change = (label: string, status: Member["status"], note: string, done: string, primary = false) => (
    <PanelButton label={label} title={`${label}: ${m.name}`} variant={primary ? "default" : "outline"}>
      <p className="text-sm">{note}</p>
      <SaveForm
        schema={z.object({ reason: z.string().trim().min(3, "Give a reason.") })}
        submitLabel={label}
        done={done}
        fields={[{ name: "reason", label: "Reason", multiline: true, hint: "It is kept in the audit log." }]}
        onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/memberships/${m.id}/status`, doneSchema, { status, ...values })}
      />
    </PanelButton>
  );
  return (
    <Section title="Membership" action={<Badge variant={MEMBER_STATUS[m.status].variant}>{MEMBER_STATUS[m.status].label}</Badge>}>
      <p className="text-sm break-words"><span className="text-muted-foreground">Email:</span> {m.email}<br /><span className="text-muted-foreground">Joined:</span> {formatDate(m.joinedAt)}</p>
      {can("member.update") && !self && m.status !== "ended" && (
        <div className="flex flex-wrap gap-2">
          {m.status === "active"
            ? change("Suspend", "suspended", "They lose access at once and keep their roles, so you can let them back in later.", "Suspended.")
            : change("Let back in", "active", "They get access again, with the roles they had.", "They are back in.", true)}
          {change("End membership", "ended", "This removes every role and can't be undone. To return, the person must apply again. Their shareholder record and money are not touched.", "Membership ended.")}
        </div>
      )}
      {m.status === "ended" && <p className="text-sm">This membership ended. The person can apply again with the short name &quot;{organization.slug}&quot;.</p>}
    </Section>
  );
}

function Access({ membershipId, manage }: { membershipId: string; manage: boolean }) {
  const { organization } = useOrganization();
  const access = useOrgQuery(`/permissions/members/${membershipId}`, memberAccessSchema);
  const roles = useOrgQuery("/permissions/roles", z.array(roleSchema));
  const path = `/organizations/${organization.id}/permissions/members/${membershipId}`;
  const giveRole = manage && (
    <PanelButton label="Give a role">
      <SaveForm
        schema={newRole}
        submitLabel="Give role"
        done="The role was given."
        fields={[{ name: "roleId", label: "Role", options: [{ value: "", label: "Choose…" }, ...(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))], hint: "You can only give permissions you have yourself." }, daysField]}
        onSubmit={(values) => callApi("POST", `${path}/roles`, createdSchema, { roleId: values.roleId, expiresAt: expiry(values.days) })}
      />
    </PanelButton>
  );
  const giveOne = manage && (
    <PanelButton label="Allow or deny one">
      <SaveForm
        schema={newGrant}
        submitLabel="Save"
        done="Saved."
        fields={[
          { name: "effect", label: "Allow or deny", options: [{ value: "allow", label: "Allow" }, { value: "deny", label: "Deny" }] },
          { name: "permission", label: "Permission", options: PERMISSIONS.map((p) => ({ value: p, label: permissionName(p) })) },
          daysField,
          { name: "reason", label: "Reason" },
        ]}
        onSubmit={({ days: length, ...values }) => callApi("POST", `${path}/grants`, createdSchema, { ...values, expiresAt: expiry(length) })}
      />
    </PanelButton>
  );
  return (
    <>
      <Section title="Roles" action={giveRole}>
        <Loaded query={access}>
          {({ roles: held }) => held.length === 0 ? <p className="text-muted-foreground text-sm">No role yet, so this person sees almost nothing.</p> : (
            <ul className="divide-y">
              {held.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span><span className="font-medium">{r.name}</span><span className="text-muted-foreground block text-sm">{until(r.expiresAt)}</span></span>
                  {manage && <ActionButton label="Remove" about={r.name} confirm={`Remove the role ${r.name}? What it allowed stops at once.`} run={() => callApi("DELETE", `${path}/roles/${r.id}`, doneSchema)} />}
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Section>
      <Section title="Single permissions" about="On top of the roles. A denied permission always wins." action={giveOne}>
        <Loaded query={access}>
          {({ grants }) => grants.length === 0 ? <p className="text-muted-foreground text-sm">None.</p> : (
            <ul className="divide-y">
              {grants.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-medium"><Badge variant={g.effect === "deny" ? "destructive" : "success"}>{g.effect === "deny" ? "Denied" : "Allowed"}</Badge> {permissionName(g.permission)}</span>
                    <span className="text-muted-foreground block text-sm break-words">{until(g.expiresAt)}. Reason: {g.reason}</span>
                  </span>
                  {manage && <ActionButton label="Remove" about={permissionName(g.permission)} confirm="Remove this? Then only the roles decide." run={() => callApi("DELETE", `${path}/grants/${g.id}`, doneSchema)} />}
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Section>
    </>
  );
}
