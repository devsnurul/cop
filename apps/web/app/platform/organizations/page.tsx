"use client";

import { doneSchema, platformOrganizationDetailsSchema, platformOrganizationSchema } from "@cop/contracts";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { z } from "zod";
import { formatDate, Loaded, PageHeading, Pages, SaveForm, Section, usePages } from "@/components/app-ui";
import { Meter } from "@/components/figures";
import { Filters, Pick, Search } from "@/components/filters";
import { PanelButton } from "@/components/panel";
import { queryOf, ReasonPanel, reasonField, size, StatusBadge, usePlans, usePlatform, useSettled } from "@/components/platform";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Facts, Table } from "@/components/ui/data";
import { callApi } from "@/lib/api";
import { AnnouncementPanel } from "../announcement-panel";

export default function Page() {
  const id = useSearchParams().get("id");
  // Here and not in the list, so they are still there after looking at one organization.
  const [filters, setFilters] = useState({ search: "", status: "", plan: "" });
  return id ? <Details id={id} /> : <List filters={filters} setFilters={setFilters} />;
}

type FilterValues = { search: string; status: string; plan: string };
function List({ filters, setFilters }: { filters: FilterValues; setFilters: (filters: FilterValues) => void }) {
  const plans = usePlans().data ?? [];
  const search = useSettled(filters.search);
  const organizations = usePages(`/platform/organizations?${queryOf({ ...filters, search })}`, platformOrganizationSchema);
  const planName = (key: string) => plans.find((p) => p.key === key)?.name ?? key;
  return (
    <Section title="All organizations">
      <Filters>
        <Search label="Search by name or short name" value={filters.search} onChange={(value) => setFilters({ ...filters, search: value })} />
        <Pick label="Status" value={filters.status} onChange={(status) => setFilters({ ...filters, status })} options={[{ value: "", label: "All" }, { value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }]} />
        <Pick label="Plan" value={filters.plan} onChange={(plan) => setFilters({ ...filters, plan })} options={[{ value: "", label: "All" }, ...plans.map((p) => ({ value: p.key, label: p.name }))]} />
      </Filters>
      <Pages query={organizations} empty={filters.search || filters.status || filters.plan ? "No organization matches these filters." : "No organizations yet."}>
        {(list) => (
          <Table
            text
            head={["Organization", "Plan", "Members", "Last activity", "Status"]}
            keys={list.map((o) => o.id)}
            rows={list.map((o) => [
              <Link key="name" href={`/platform/organizations?id=${o.id}`} prefetch={false} className="group block">
                <span className="font-medium underline-offset-4 group-hover:underline">{o.name}</span>
                <span className="text-muted-foreground block text-xs font-normal">{o.slug}</span>
              </Link>,
              planName(o.planKey), o.members, o.lastActivityAt ? formatDate(o.lastActivityAt) : "None", <StatusBadge key="status" status={o.status} />,
            ])}
          />
        )}
      </Pages>
    </Section>
  );
}

const Usage = ({ label, used, limit, show = (value) => value.toLocaleString("en-IN") }: { label: string; used: number; limit: number; show?: (value: number) => string }) => (
  <div className="space-y-2">
    <p className="flex justify-between gap-4 text-sm">
      <span>{label}</span>
      <span className="text-muted-foreground tabular-nums">{show(used)} of {show(limit)}{used >= limit && <strong className="text-destructive font-medium">, full</strong>}</span>
    </p>
    <Meter part={String(used)} whole={String(limit)} className="h-2" />
  </div>
);

function Details({ id }: { id: string }) {
  const organization = usePlatform(`/organizations/${encodeURIComponent(id)}`, platformOrganizationDetailsSchema);
  const back = { href: "/platform/organizations", label: "Organizations" };
  if (!organization.data) return <><PageHeading title="Organization" back={back} /><Loaded query={organization}>{() => null}</Loaded></>;
  const o = organization.data;
  const { limits } = o.plan;
  const path = `/organizations/${o.id}/status`;
  return (
    <>
      <PageHeading title={o.name} about={o.slug} back={back} badge={<StatusBadge status={o.status} />} />
      <div className="flex flex-wrap gap-2">
        <AnnouncementPanel organization={o} />
        {o.status === "active" ? (
          <ReasonPanel label="Suspend" title={`Suspend ${o.name}`} note={<>All {o.members} members lose access at once, until you activate it again. Nothing is deleted.</>} done="Suspended." path={path} body={{ status: "suspended" }} />
        ) : (
          <ReasonPanel label="Activate" title={`Activate ${o.name}`} variant="default" note="Its members can open it again right away." done="Activated." path={path} body={{ status: "active" }} />
        )}
        <Button asChild variant="ghost" size="sm"><Link prefetch={false} href={`/platform/audit?organization=${o.id}`}>Its events <ArrowRight aria-hidden /></Link></Button>
      </div>
      <Section title={`Plan: ${o.plan.name}`} about="Use against the limits. At a limit, nothing more can be added, and what is there stays." action={<ChangePlan id={o.id} current={o.planKey} />}>
        <div className="space-y-5">
          <Usage label="Active members" used={o.usage.members} limit={limits.members} />
          <Usage label="Funds" used={o.usage.funds} limit={limits.funds} />
          <Usage label="File storage" used={o.usage.storageBytes} limit={limits.storageBytes} show={size} />
        </div>
      </Section>
      <Section title="Details">
        <Facts
          items={[
            ["Created", formatDate(o.createdAt)], ["Last activity", o.lastActivityAt ? formatDate(o.lastActivityAt) : "None"], ["Timezone", o.timezone.replaceAll("_", " ")],
            ["Suspended members", o.suspendedMembers], ["Documents", o.documents], ["2FA for every member", o.requireMfa ? <Badge key="mfa" variant="success">Required</Badge> : "Not required"],
          ]}
        />
      </Section>
    </>
  );
}

const planForm = z.object({ planKey: z.string().min(1, "Choose a plan."), reason: z.string().trim().min(3, "Give a reason.") });
function ChangePlan({ id, current }: { id: string; current: string }) {
  const others = (usePlans().data ?? []).filter((p) => p.active && p.key !== current);
  return (
    <PanelButton label="Change plan">
      {others.length === 0 ? (
        <p className="text-sm">There is no other active plan. <Link className="font-medium underline underline-offset-4" href="/platform/plans">Create one</Link> first.</p>
      ) : (
        <>
          <p className="text-sm">The new limits count from now on. If the organization already uses more, it keeps everything but can&apos;t add more. Nobody is charged.</p>
          <SaveForm
            schema={planForm}
            submitLabel="Change plan"
            done="Plan changed."
            fields={[{ name: "planKey", label: "New plan", options: others.map((p) => ({ value: p.key, label: `${p.name}: ${p.limits.members} members, ${p.limits.funds} funds, ${size(p.limits.storageBytes)}` })) }, reasonField]}
            onSubmit={(values) => callApi("POST", `/platform/organizations/${id}/plan`, doneSchema, values)}
          />
        </>
      )}
    </PanelButton>
  );
}
