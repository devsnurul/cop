"use client";

import { createdSchema, doneSchema, memberAccessSchema, memberSchema, PERMISSIONS, roleSchema } from "@cop/contracts";
import { useParams } from "next/navigation";
import { z } from "zod";
import { ActionButton, Disclosure, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { callApi } from "@/lib/api";
import { permissionName } from "@/lib/permission-names";

const days = z.string().regex(/^(\d{1,3})?$/, "Enter a number of days, or leave it empty.");
const newRole = z.object({ roleId: z.string().min(1, "Choose a role."), days });
const newGrant = z.object({ permission: z.string(), effect: z.string(), days, reason: z.string().trim().min(3, "Give a reason.") });
const expiry = (value: string) => (Number(value) > 0 ? new Date(Date.now() + Number(value) * 86_400_000).toISOString() : null);
const until = (time: number | null) => (time ? `, until ${formatDate(new Date(time).toISOString())}` : "");

export default function Page() {
  const { membershipId } = useParams<{ membershipId: string }>();
  const { organization, can } = useOrganization();
  const access = useOrgQuery(`/permissions/members/${membershipId}`, memberAccessSchema);
  const roles = useOrgQuery("/permissions/roles", z.array(roleSchema));
  const member = useOrgQuery("/memberships", z.array(memberSchema), can("member.read")).data?.find((m) => m.id === membershipId);
  const path = `/organizations/${organization.id}/permissions/members/${membershipId}`;
  const manage = can("role.manage") && membershipId !== organization.myMembershipId;
  return (
    <>
      {member && (
        <p className="text-lg font-medium">
          {member.name} <span className="text-muted-foreground text-base font-normal">{member.email}</span>
        </p>
      )}
      <Section title="Roles">
        <Loaded query={access}>
          {({ roles: held }) => (
            <ul className="divide-y">
              {held.length === 0 && <li>No role yet.</li>}
              {held.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span>
                    {r.name}
                    {until(r.expiresAt)}
                  </span>
                  {manage && <ActionButton label="Remove" confirm={`Remove the role ${r.name}?`} run={() => callApi("DELETE", `${path}/roles/${r.id}`, doneSchema)} />}
                </li>
              ))}
            </ul>
          )}
        </Loaded>
        {manage && (
          <Disclosure label="Give a role">
            <SaveForm
              schema={newRole}
              submitLabel="Give role"
              done="Saved."
              fields={[
                { name: "roleId", label: "Role", options: [{ value: "", label: "Choose…" }, ...(roles.data ?? []).map((r) => ({ value: r.id, label: r.name }))], hint: "You can only give permissions you have yourself." },
                { name: "days", label: "Ends after how many days", numeric: true, hint: "Leave empty for no end." },
              ]}
              onSubmit={(values) => callApi("POST", `${path}/roles`, createdSchema, { roleId: values.roleId, expiresAt: expiry(values.days) })}
            />
          </Disclosure>
        )}
      </Section>
      <Section title="Single permissions">
        <p className="text-muted-foreground text-sm">A denied permission always wins over a role.</p>
        <Loaded query={access}>
          {({ grants }) => (
            <ul className="divide-y">
              {grants.length === 0 && <li>None.</li>}
              {grants.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <span>
                    {g.effect === "deny" ? "Denied" : "Allowed"}: {permissionName(g.permission)}
                    {until(g.expiresAt)}. {g.reason}
                  </span>
                  {manage && <ActionButton label="Remove" confirm="Remove this permission?" run={() => callApi("DELETE", `${path}/grants/${g.id}`, doneSchema)} />}
                </li>
              ))}
            </ul>
          )}
        </Loaded>
        {manage && (
          <Disclosure label="Allow or deny one permission">
            <SaveForm
              schema={newGrant}
              submitLabel="Save"
              done="Saved."
              fields={[
                { name: "effect", label: "Allow or deny", options: [{ value: "allow", label: "Allow" }, { value: "deny", label: "Deny" }] },
                { name: "permission", label: "Permission", options: PERMISSIONS.map((p) => ({ value: p, label: permissionName(p) })) },
                { name: "days", label: "Ends after how many days", numeric: true, hint: "Leave empty for no end." },
                { name: "reason", label: "Reason" },
              ]}
              onSubmit={({ days: length, ...values }) => callApi("POST", `${path}/grants`, createdSchema, { ...values, expiresAt: expiry(length) })}
            />
          </Disclosure>
        )}
      </Section>
    </>
  );
}
