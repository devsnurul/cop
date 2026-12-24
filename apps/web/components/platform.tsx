"use client";

import { doneSchema, planSchema, signedOutSchema } from "@cop/contracts";
import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { z, type ZodType } from "zod";
import { PageHeading, SaveForm } from "@/components/app-ui";
import { PanelButton } from "@/components/panel";
import { SignedIn } from "@/components/signed-in";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { callApi, retry } from "@/lib/api";
import { findPage, PLATFORM_PAGES } from "@/lib/navigation";

/** The frame of the super admin panel. The API answers everyone else with "not found", and so does this. */
export function PlatformLayout({ children }: { children: ReactNode }) {
  return (
    <SignedIn>
      {(me) => me.platformAdmin ? <Frame>{children}</Frame> : (
        <>
          <PageHeading title="Page not found" about="The address may be wrong, or the page was moved." />
          <Button asChild variant="outline"><Link href="/organizations">Go to your organizations</Link></Button>
        </>
      )}
    </SignedIn>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const page = findPage(usePathname().slice("/platform".length), PLATFORM_PAGES);
  const item = useSearchParams().get("id");
  return (
    <>
      {page && !item && <PageHeading title={page.label} about={page.about} />}
      {children}
      <p className="text-muted-foreground flex items-start gap-2 border-t pt-6 text-sm">
        <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
        You see names, counts and account details here. An organization&apos;s money records and documents are private to its members, and this panel can&apos;t open them.
      </p>
    </>
  );
}

export const usePlatform = <T extends ZodType>(path: string, schema: T, refetchInterval: number | false = false) =>
  useQuery({ queryKey: ["platform", path], queryFn: () => callApi("GET", `/platform${path}`, schema), retry, refetchInterval });
export const usePlans = () => usePlatform("/plans", z.array(planSchema));

/** The value, once it has not changed for a moment. A search then sends one request and not one for each letter. */
export function useSettled(value: string) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/** Leaves out empty filters. */
export const queryOf = (filters: Record<string, string>) => new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== "")).toString();

export function StatusBadge({ status }: { status: "active" | "suspended" | "deactivated" }) {
  return <Badge variant={status === "active" ? "success" : "destructive"}>{status.charAt(0).toUpperCase() + status.slice(1)}</Badge>;
}

const GB = 1024 ** 3;
export const inGb = (bytes: number) => String(Number((bytes / GB).toFixed(3)));
export const toBytes = (gb: string) => Math.round(Number(gb) * GB);
export const size = (bytes: number) => (bytes >= GB ? `${Number((bytes / GB).toFixed(1))} GB` : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`);

export const reasonField = { name: "reason", label: "Reason", hint: "It is kept in the audit log.", multiline: true } as const;
const reasonForm = z.object({ reason: z.string().trim().min(3, "Give a reason.") });

/** A change that affects someone: says what will happen, and asks why. */
export function ReasonPanel({ label, about, title, note, done, path, body, variant }: { label: string; about?: string; title: string; note: ReactNode; done: string | ((reply: z.output<typeof signedOutSchema>) => string); path: string; body?: object; variant?: ComponentProps<typeof PanelButton>["variant"] }) {
  return (
    <PanelButton label={label} about={about} title={title} variant={variant}>
      <p className="text-sm">{note}</p>
      <SaveForm schema={reasonForm} submitLabel={label} done={typeof done === "string" ? done : ""} fields={[reasonField]} onSubmit={(values) => {
        const input = { ...body, ...values };
        return typeof done === "string" ? callApi("POST", `/platform${path}`, doneSchema, input) : callApi("POST", `/platform${path}`, signedOutSchema, input).then(done);
      }} />
    </PanelButton>
  );
}
