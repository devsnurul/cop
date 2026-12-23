"use client";

import { createdSchema, doneSchema, PERMISSIONS, roleSchema, type Role } from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Disclosure, Loaded, Section } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { callApi } from "@/lib/api";
import { permissionName } from "@/lib/permission-names";

export default function Page() {
  const { organization, can } = useOrganization();
  const roles = useOrgQuery("/permissions/roles", z.array(roleSchema));
  return (
    <Section title="Roles">
      <Loaded query={roles}>
        {(list) => (
          <>
            {can("role.manage") && (
              <Disclosure label="Create a role">
                <RoleForm key={list.length} roles={list} />
              </Disclosure>
            )}
            <ul className="divide-y">
              {list.map((role) => (
                <li key={role.id} className="space-y-2 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-medium">{role.name}</h3>
                    <Badge variant="outline">{role.builtIn ? "Built in" : "Custom"}</Badge>
                  </div>
                  <Disclosure label={`Permissions (${role.rules.length})`}>
                    {role.parentRoleId && <p className="text-sm">Also has everything from {list.find((r) => r.id === role.parentRoleId)?.name}.</p>}
                    <ul className="columns-1 text-sm sm:columns-2">
                      {role.rules.map((rule) => (
                        <li key={rule.permission + rule.effect}>
                          {rule.effect === "deny" && "Denied: "}
                          {permissionName(rule.permission)}
                          {rule.conditions.ownOnly ? " (own records)" : Object.keys(rule.conditions).length > 0 && " (with limits)"}
                        </li>
                      ))}
                    </ul>
                  </Disclosure>
                  {!role.builtIn && can("role.manage") && (
                    <>
                      <Disclosure label="Change">
                        <RoleForm key={JSON.stringify(role)} roles={list} role={role} />
                      </Disclosure>
                      <ActionButton
                        label="Delete" confirm={`Delete the role ${role.name}?`}
                        run={() => callApi("DELETE", `/organizations/${organization.id}/permissions/roles/${role.id}`, doneSchema)}
                      />
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </Loaded>
    </Section>
  );
}

const BOX = "bg-background h-9 rounded-md border px-2 text-sm";

function RoleForm({ roles, role }: { roles: Role[]; role?: Role }) {
  const { organization } = useOrganization();
  const [name, setName] = useState(role?.name ?? "");
  const [parent, setParent] = useState(role?.parentRoleId ?? "");
  const [rules, setRules] = useState<Role["rules"]>(role?.rules ?? []);
  const path = `/organizations/${organization.id}/permissions/roles`;
  const set = (permission: Role["rules"][number]["permission"], effect: string) => {
    // Limits set through the API stay when only the effect changes.
    const conditions = rules.find((r) => r.permission === permission)?.conditions ?? {};
    const others = rules.filter((r) => r.permission !== permission);
    setRules(effect === "" ? others : [...others, { permission, effect: effect as "allow" | "deny", conditions }]);
  };
  const save = () => callApi(role ? "PUT" : "POST", role ? `${path}/${role.id}` : path, createdSchema, { name, parentRoleId: parent || null, rules });
  return (
    <div className="space-y-4">
      <label className="grid gap-1 text-sm font-medium">
        Name
        <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="grid gap-1 text-sm font-medium">
        Start from
        <select className={BOX} value={parent} onChange={(e) => setParent(e.target.value)}>
          <option value="">Nothing</option>
          {roles.filter((r) => r.builtIn).map((r) => (
            <option key={r.id} value={r.id}>
              Everything from {r.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Permissions</legend>
        {PERMISSIONS.map((permission) => (
          <label key={permission} className="flex items-center justify-between gap-2 text-sm">
            {permissionName(permission)}
            <select className={BOX} value={rules.find((r) => r.permission === permission)?.effect ?? ""} onChange={(e) => set(permission, e.target.value)}>
              <option value="">Not set</option>
              <option value="allow">Allow</option>
              <option value="deny">Deny</option>
            </select>
          </label>
        ))}
      </fieldset>
      <ActionButton label="Save role" run={save} />
    </div>
  );
}
