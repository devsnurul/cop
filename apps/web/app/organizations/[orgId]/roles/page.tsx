"use client";

import { createdSchema, doneSchema, roleSchema, type Role } from "@cop/contracts";
import { Check, Plus, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Loaded, Section } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { callApi } from "@/lib/api";
import { PERMISSION_GROUPS } from "@/lib/permission-names";
import { cn } from "@/lib/utils";

export default function Page() {
  const roles = useOrgQuery("/permissions/roles", z.array(roleSchema));
  return <Loaded query={roles}>{(list) => <Roles roles={list} />}</Loaded>;
}

function Roles({ roles }: { roles: Role[] }) {
  const { can } = useOrganization();
  const wanted = useSearchParams().get("role");
  const role = roles.find((r) => r.id === wanted) ?? roles[0];
  return (
    <div className="grid items-start gap-6 md:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="space-y-4">
        <nav aria-label="Roles">
          <ul className="flex gap-1 max-md:flex-wrap md:flex-col">
            {roles.map((r) => (
              <li key={r.id}>
                <Link
                  href={`?role=${r.id}`}
                  replace
                  scroll={false}
                  prefetch={false}
                  aria-current={r === role ? "true" : undefined}
                  className={cn("flex items-center justify-between gap-3 rounded-md px-3 py-2 text-sm transition-colors", r === role ? "bg-secondary text-secondary-foreground font-medium" : "text-muted-foreground hover:bg-accent hover:text-foreground")}
                >
                  {r.name} {!r.builtIn && <span className="text-xs font-normal">Custom</span>}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {can("role.manage") && <PanelButton label="Create a role" icon={Plus} wide><RoleForm roles={roles} /></PanelButton>}
      </div>
      {role && <Details key={role.id} role={role} roles={roles} />}
    </div>
  );
}

function Details({ role, roles }: { role: Role; roles: Role[] }) {
  const { organization, can } = useOrganization();
  const parent = roles.find((r) => r.id === role.parentRoleId);
  const groups = PERMISSION_GROUPS.map((g) => ({ ...g, permissions: g.permissions.flatMap((p) => role.rules.filter((r) => r.permission === p.permission).map((rule) => ({ ...p, rule }))) })).filter((g) => g.permissions.length > 0);
  const limits = (rule: Role["rules"][number]) => (rule.conditions.ownOnly ? ", own records only" : Object.keys(rule.conditions).length > 0 ? ", with limits" : "");
  return (
    <Section title={role.name} about={role.builtIn ? "Built in. It can't be changed, but a new role can start from it." : "Made by your organization."}>
      {!role.builtIn && can("role.manage") && (
        <div className="flex flex-wrap items-start gap-2">
          <PanelButton label="Change" title={`Change ${role.name}`} wide><RoleForm roles={roles} role={role} /></PanelButton>
          <ActionButton label="Delete" confirm={`Delete the role ${role.name}? This works only if nobody has it.`} run={() => callApi("DELETE", `/organizations/${organization.id}/permissions/roles/${role.id}`, doneSchema)} />
        </div>
      )}
      {parent && <p className="text-sm">It also has everything from <Link className="font-medium underline underline-offset-4" replace scroll={false} href={`?role=${parent.id}`}>{parent.name}</Link>.</p>}
      {groups.length === 0 && <p className="text-muted-foreground text-sm">No permissions of its own.</p>}
      <dl className="divide-y text-sm">
        {groups.map((g) => (
          <div key={g.subject} className="grid gap-2 py-3 sm:grid-cols-[11rem_1fr]">
            <dt className="font-medium">{g.subject}</dt>
            <dd className="flex flex-wrap gap-1.5">
              {g.permissions.map(({ permission, action, rule }) => (
                <Badge key={permission + rule.effect} variant={rule.effect === "deny" ? "destructive" : "secondary"}>
                  {rule.effect === "deny" ? <X aria-hidden /> : <Check aria-hidden />} {rule.effect === "deny" && "Never "}{action}{limits(rule)}
                </Badge>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

const BOX = "bg-card h-9 rounded-md border px-2.5 text-sm";

function RoleForm({ roles, role }: { roles: Role[]; role?: Role }) {
  const { organization } = useOrganization();
  const [name, setName] = useState(role?.name ?? "");
  const [parent, setParent] = useState(role?.parentRoleId ?? "");
  const [rules, setRules] = useState<Role["rules"]>(role?.rules ?? []);
  const [saved, setSaved] = useState(false);
  const path = `/organizations/${organization.id}/permissions/roles`;
  const set = (permission: Role["rules"][number]["permission"], effect: string) => {
    // Limits set through the API stay when only the effect changes.
    const conditions = rules.find((r) => r.permission === permission)?.conditions ?? {};
    const others = rules.filter((r) => r.permission !== permission);
    setRules(effect === "" ? others : [...others, { permission, effect: effect as "allow" | "deny", conditions }]);
  };
  const save = async () => {
    await callApi(role ? "PUT" : "POST", role ? `${path}/${role.id}` : path, createdSchema, { name, parentRoleId: parent || null, rules });
    setSaved(true);
  };
  if (saved) return <p role="status" className="text-success font-medium">The role {name} is saved. You can close this.</p>;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">
          Name
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Start from
          <select className={cn(BOX, "h-10 text-base")} value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">Nothing</option>
            {roles.filter((r) => r.builtIn).map((r) => <option key={r.id} value={r.id}>Everything from {r.name}</option>)}
          </select>
        </label>
      </div>
      <p className="text-muted-foreground text-sm">You can only give permissions you have yourself. &quot;Never&quot; wins over every other role a person has.</p>
      <div className="divide-y border-y">
        {PERMISSION_GROUPS.map((g) => (
          <fieldset key={g.subject} className="flex flex-wrap items-start gap-x-6 gap-y-3 py-3">
            <legend className="sr-only">{g.subject}</legend>
            <span aria-hidden className="w-40 pt-6 text-sm font-medium max-sm:w-full max-sm:pt-0">{g.subject}</span>
            {g.permissions.map(({ permission, action }) => {
              const effect = rules.find((r) => r.permission === permission)?.effect ?? "";
              return (
                <label key={permission} className="text-muted-foreground grid gap-1 text-xs">
                  {action}
                  <select className={cn(BOX, "text-foreground", effect === "allow" && "border-success text-success font-medium", effect === "deny" && "border-destructive text-destructive font-medium")} value={effect} onChange={(e) => set(permission, e.target.value)}>
                    <option value="">Not set</option>
                    <option value="allow">Allow</option>
                    <option value="deny">Never</option>
                  </select>
                </label>
              );
            })}
          </fieldset>
        ))}
      </div>
      <ActionButton label="Save role" run={save} />
    </div>
  );
}
