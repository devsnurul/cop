"use client";

import { platformUserDetailsSchema, platformUserSchema } from "@cop/contracts";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { formatDate, Loaded, PageHeading, Pages, Section, usePages } from "@/components/app-ui";
import { Filters, Pick, Search } from "@/components/filters";
import { queryOf, ReasonPanel, StatusBadge, usePlatform, useSettled } from "@/components/platform";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Facts, Table } from "@/components/ui/data";
import { deviceName } from "@/lib/device";
import { useMe } from "@/lib/session";

type FilterValues = { search: string; status: string };

export default function Page() {
  const id = useSearchParams().get("id");
  const [filters, setFilters] = useState({ search: "", status: "" });
  return id ? <Details id={id} /> : <List filters={filters} setFilters={setFilters} />;
}

function List({ filters, setFilters }: { filters: FilterValues; setFilters: (filters: FilterValues) => void }) {
  const search = useSettled(filters.search);
  const users = usePages(`/platform/users?${queryOf({ ...filters, search })}`, platformUserSchema);
  return (
    <Section title="All users">
      <Filters>
        <Search label="Search by name or email" value={filters.search} onChange={(value) => setFilters({ ...filters, search: value })} />
        <Pick label="Status" value={filters.status} onChange={(status) => setFilters({ ...filters, status })} options={[{ value: "", label: "All" }, { value: "active", label: "Active" }, { value: "deactivated", label: "Deactivated" }]} />
      </Filters>
      <Pages query={users} empty={filters.search || filters.status ? "Nobody matches these filters." : "No users yet."}>
        {(list) => (
          <Table
            text
            head={["Name", "Organizations", "2FA", "Last activity", "Status"]}
            keys={list.map((u) => u.id)}
            rows={list.map((u) => [
              <Link key="name" href={`/platform/users?id=${u.id}`} prefetch={false} className="group block">
                <span className="font-medium underline-offset-4 group-hover:underline">{u.name}</span> {u.platformAdmin && <Badge variant="secondary">Administrator</Badge>}
                <span className="text-muted-foreground block text-xs font-normal break-all">{u.email}</span>
              </Link>,
              u.organizations, u.mfaEnabled ? "On" : "Off", u.lastActivityAt ? formatDate(u.lastActivityAt) : "None", <StatusBadge key="status" status={u.status} />,
            ])}
          />
        )}
      </Pages>
    </Section>
  );
}

const MEMBERSHIP = { active: "Active", suspended: "Suspended", ended: "Ended" };

function Details({ id }: { id: string }) {
  const user = usePlatform(`/users/${encodeURIComponent(id)}`, platformUserDetailsSchema);
  const self = useMe().data?.id === id;
  const back = { href: "/platform/users", label: "Users" };
  if (!user.data) return <><PageHeading title="User" back={back} /><Loaded query={user}>{() => null}</Loaded></>;
  const u = user.data;
  const path = `/users/${u.id}`;
  return (
    <>
      <PageHeading title={u.name} about={u.email} back={back} badge={<><StatusBadge status={u.status} />{u.platformAdmin && <Badge variant="secondary">Administrator</Badge>}</>} />
      <div className="flex flex-wrap gap-2">
        {/* Also without a session, because API keys and connected apps work on their own. */}
        <ReasonPanel
          label="Sign out everywhere"
          title={`Sign out ${u.name}`}
          note={`${self ? "This signs you out too, on every device including this one." : "Every device is signed out at once. The person can sign in again right away."} API keys and connected apps stop too, in every organization, and must be set up again.`}
          done={({ keysEnded, appsEnded }) => `Signed out everywhere. API keys stopped: ${keysEnded}. Apps disconnected: ${appsEnded}.`}
          path={`${path}/end-sessions`}
        />
        {!u.platformAdmin && u.status === "active" && (
          <ReasonPanel label="Make administrator" title={`Make ${u.name} an administrator`} note="Administrators can do everything in this panel, which includes removing you. Choose only people you trust fully." done={`${u.name} is now an administrator.`} path="/administrators" body={{ userId: u.id }} />
        )}
        {u.status === "deactivated" ? (
          <ReasonPanel label="Reactivate" title={`Reactivate ${u.name}`} variant="default" note="The person can sign in again, with the same organizations and roles as before." done="Reactivated." path={`${path}/status`} body={{ status: "active" }} />
        ) : !self && (
          <ReasonPanel label="Deactivate" title={`Deactivate ${u.name}`} note="The person is signed out now and can't sign in. Their API keys and connected apps stop too, and stay stopped after you reactivate the account. Their records stay, and you can reactivate the account later. If they are the only owner of an organization, nobody can manage it meanwhile." done="Deactivated." path={`${path}/status`} body={{ status: "deactivated" }} />
        )}
        <Button asChild variant="ghost" size="sm"><Link prefetch={false} href={`/platform/audit?actor=${u.id}`}>What they did <ArrowRight aria-hidden /></Link></Button>
      </div>
      <Section title="Account">
        <Facts
          items={[
            ["Joined", formatDate(u.createdAt)], ["Last activity", u.lastActivityAt ? formatDate(u.lastActivityAt) : "None"], ["2FA", u.mfaEnabled ? "On" : "Off"],
            ["Signs in with", u.signInMethods.map((m) => (m === "google" ? "Google" : "Password")).join(", ") || "Nothing"],
          ]}
        />
      </Section>
      <Section title="Organizations">
        {u.organizations.length === 0 ? <p className="text-muted-foreground text-sm">Not a member anywhere.</p> : (
          <Table
            text
            head={["Organization", "Roles", "Membership"]}
            keys={u.organizations.map((o) => o.id)}
            rows={u.organizations.map((o) => [
              <Link key="name" prefetch={false} href={`/platform/organizations?id=${o.id}`} className="font-medium underline-offset-4 hover:underline">{o.name}</Link>, o.roles.join(", ") || "No role", MEMBERSHIP[o.membershipStatus],
            ])}
          />
        )}
      </Section>
      <Section title="Signed in now">
        {u.sessions.length === 0 ? <p className="text-muted-foreground text-sm">Not signed in on any device.</p> : (
          <Table text head={["Device", "Since", "Ends"]} keys={u.sessions.map((s) => s.id)} rows={u.sessions.map((s) => [deviceName(s.userAgent), formatDate(s.createdAt), formatDate(s.expiresAt)])} />
        )}
      </Section>
    </>
  );
}
