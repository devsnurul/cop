"use client";

import { doneSchema, formatTaka, parseTaka, planKeySchema, type Plan } from "@cop/contracts";
import { z } from "zod";
import { Loaded, SaveForm, Section } from "@/components/app-ui";
import { PanelButton } from "@/components/panel";
import { inGb, reasonField, size, toBytes, usePlans } from "@/components/platform";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { callApi } from "@/lib/api";

const whole = z.string().regex(/^[1-9]\d{0,8}$/, "Enter a whole number above zero.");
const form = z.object({
  key: planKeySchema.shape.key, name: z.string().trim().min(2, "Enter at least 2 characters."), members: whole, funds: whole,
  storage: z.string().regex(/^\d{1,6}(\.\d{1,3})?$/, "Enter gigabytes, such as 5 or 0.5.").refine((gb) => Number(gb) > 0, "Enter more than zero."),
  price: z.string().refine((text) => text.trim() === "" || parseTaka(text) !== null, "Enter an amount, such as 500, or leave it empty."),
  active: z.enum(["yes", "no"]), reason: z.string().trim().min(3, "Give a reason."),
});
/** New organizations start on it, so it can't be closed. */
const DEFAULT = "free";

export default function Page() {
  const plans = usePlans();
  return (
    <>
      <Section title="No payments yet" action={<PanelButton label="Create a plan" variant="default"><PlanForm taken={plans.data?.map((p) => p.key) ?? []} /></PanelButton>}>
        <p className="text-muted-foreground max-w-prose text-sm">Nobody is charged, and no price is shown to organizations. A price here is only a note for later. The limits already work: at a limit, an organization can&apos;t add more.</p>
      </Section>
      <Loaded query={plans} empty="No plans.">
        {(list) => (
          <ul className="grid gap-6 md:grid-cols-2">
            {list.map((plan) => (
              <li key={plan.key}>
                <Card className="h-full">
                  <CardHeader>
                    <CardTitle className="flex flex-wrap items-center gap-2"><h2>{plan.name}</h2>{plan.key === DEFAULT && <Badge variant="secondary">New organizations start here</Badge>}{!plan.active && <Badge variant="outline">Closed</Badge>}</CardTitle>
                    <CardDescription>{plan.organizations === 1 ? "1 organization" : `${plan.organizations} organizations`}</CardDescription>
                    <CardAction><PanelButton label="Edit" about={plan.name} title={`Edit ${plan.name}`}><PlanForm plan={plan} taken={[]} /></PanelButton></CardAction>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-3xl font-semibold tracking-tight">{plan.price === null ? <span className="text-muted-foreground text-lg font-normal tracking-normal">No price set</span> : `৳${formatTaka(plan.price)}`}</p>
                    <dl className="grid grid-cols-3 gap-4 border-t pt-4 text-sm">
                      {[["Members", plan.limits.members.toLocaleString("en-IN")], ["Funds", plan.limits.funds.toLocaleString("en-IN")], ["Storage", size(plan.limits.storageBytes)]].map(([label, value]) => (
                        <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold">{value}</dd></div>
                      ))}
                    </dl>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </>
  );
}

function PlanForm({ plan, taken }: { plan?: Plan; taken: string[] }) {
  // The address replaces a plan with the same key, so a new one must not take over an existing one by mistake.
  const schema = plan ? form : form.refine((f) => !taken.includes(f.key), { path: ["key"], message: "Another plan has this key." });
  const storage = plan ? inGb(plan.limits.storageBytes) : "5";
  return (
    <>
      {plan && plan.organizations > 0 && <p className="text-sm">This changes the limits of {plan.organizations === 1 ? "1 organization" : `${plan.organizations} organizations`} at once. One that already uses more keeps everything, but can&apos;t add more.</p>}
      <SaveForm
        schema={schema}
        submitLabel={plan ? "Save plan" : "Create plan"}
        done={plan ? "Plan saved." : "Plan created."}
        fields={[
          ...(plan ? [] : [{ name: "key" as const, label: "Key", hint: "Lowercase letters, numbers and dashes, such as group-plus. It can't be changed later." }]),
          { name: "name", label: "Name", value: plan?.name ?? "" },
          { name: "members", label: "Active members", numeric: true, value: String(plan?.limits.members ?? 100) },
          { name: "funds", label: "Funds", numeric: true, value: String(plan?.limits.funds ?? 20) },
          { name: "storage", label: "File storage in GB", value: storage },
          { name: "price", label: "Price in taka", value: plan?.price ? formatTaka(plan.price) : "", hint: "Optional. Nobody is charged." },
          ...(plan?.key === DEFAULT ? [] : [{ name: "active" as const, label: "Can be given to organizations", value: plan?.active === false ? "no" : "yes", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No, keep it only where it is used now" }] }]),
          reasonField,
        ]}
        hidden={{ ...(plan ? { key: plan.key } : {}), ...(plan?.key === DEFAULT ? { active: "yes" as const } : {}) }}
        onSubmit={(v) =>
          callApi("PUT", `/platform/plans/${v.key}`, doneSchema, {
            name: v.name, active: v.active === "yes", price: v.price.trim() === "" ? null : parseTaka(v.price), reason: v.reason,
            // The text is rounded, so an unchanged one keeps the exact number.
            limits: { members: Number(v.members), funds: Number(v.funds), storageBytes: plan && v.storage === storage ? plan.limits.storageBytes : toBytes(v.storage) },
          })}
      />
    </>
  );
}
