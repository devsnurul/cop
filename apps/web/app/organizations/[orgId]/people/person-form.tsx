"use client";

import { createdSchema, dateSchema, doneSchema, memberSchema, personInputSchema, PERSON_STATUSES, type Person } from "@cop/contracts";
import { UserPlus } from "lucide-react";
import { z } from "zod";
import { SaveForm } from "@/components/app-ui";
import { useRegister } from "@/components/fees";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { callApi } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { PERSON_STATUS } from "@/lib/person-status";

const { name, joinedOn, memberNo, category, phone, email, contact } = personInputSchema.shape;
/** What the form holds. An empty box is an empty text here, and the API wants null for some of them. */
const form = z.object({
  name, joinedOn, memberNo: memberNo.unwrap(), category: category.unwrap(), phone: phone.unwrap(), email: email.unwrap(), contact: contact.unwrap(),
  bornOn: z.union([z.literal(""), dateSchema]), membershipId: z.string(), messages: z.enum(["yes", "no"]), status: z.enum(PERSON_STATUSES),
});

/** Adds someone, or changes `person`. */
export function PersonPanel({ person }: { person?: Person }) {
  return (
    <PanelButton label={person ? "Edit" : "Add a person"} title={person ? `Edit ${person.name}` : "Add a person"} icon={person ? undefined : UserPlus} variant={person ? "outline" : "default"}>
      <PersonForm person={person} />
    </PanelButton>
  );
}

function PersonForm({ person }: { person: Person | undefined }) {
  const { organization, can } = useOrganization();
  const members = useOrgQuery("/memberships", z.array(memberSchema), can("member.read"));
  const people = useRegister().data ?? [];
  const path = `/organizations/${organization.id}/people`;
  const own = person?.private;
  const linked = own?.membershipId ?? "";
  const taken = new Set(people.map((p) => p.private?.membershipId));
  const accounts = (members.data ?? []).filter((m) => m.id === linked || (m.status === "active" && !taken.has(m.id) && m.id !== organization.myMembershipId)).map((m) => ({ value: m.id, label: `${m.name} (${m.email})` }));
  // Without the list of accounts, the link stays as it is.
  if (linked && !accounts.some((a) => a.value === linked)) accounts.push({ value: linked, label: "The account linked now" });
  const categories = [...new Set(people.map((p) => p.category).filter(Boolean))].sort().slice(0, 8);
  if (members.isLoading) return null;
  return (
    <>
      {!person && <p className="text-sm">They need no account on this site. Only a name and the joining date are needed.</p>}
      <SaveForm
        schema={form}
        hidden={{ status: "active" }}
        submitLabel={person ? "Save" : "Add"}
        done={person ? "Saved." : "Added."}
        fields={[
          { name: "name", label: "Name", value: person?.name ?? "" },
          { name: "memberNo", label: "Member number", value: person?.memberNo ?? "", ...(!person && { hint: "Leave empty to get the next free number." }) },
          { name: "category", label: "Category", value: person?.category ?? "", hint: categories.length > 0 ? `Used so far: ${categories.join(", ")}.` : "Such as Senior, Junior or Life member. You can charge a fee to one category." },
          { name: "joinedOn", label: "Joined on", type: "date", value: person?.joinedOn ?? todayIn(organization.timezone) },
          ...(person ? [{ name: "status" as const, label: "Status", value: person.status, hint: "Only active people are charged fees.", options: PERSON_STATUSES.map((value) => ({ value, label: PERSON_STATUS[value].label })) }] : []),
          { name: "phone", label: "Phone", type: "tel", value: own?.phone ?? "" },
          { name: "email", label: "Email", type: "email", value: own?.email ?? "" },
          { name: "bornOn", label: "Born on", type: "date", value: own?.bornOn ?? "" },
          { name: "contact", label: "Contact person", value: own?.contact ?? "", hint: "A parent of a child, or someone to call in an emergency." },
          { name: "messages", label: "Email and SMS from the club", value: own?.noMessages ? "no" : "yes", hint: "Only sent when the club has turned this on in Settings, and to people without an account.", options: [{ value: "yes", label: "Allowed" }, { value: "no", label: "They don't want messages" }] },
          { name: "membershipId", label: "Account on this site", value: linked, hint: "Optional. With a linked account, they see their own fees, events and teams. You can't link your own account. Someone else must do that.", options: [{ value: "", label: "None" }, ...accounts] },
        ]}
        onSubmit={({ status, messages, ...values }) => {
          const body = { ...values, noMessages: messages === "no", bornOn: values.bornOn || null, membershipId: values.membershipId || null };
          return person ? callApi("PUT", `${path}/${person.id}`, doneSchema, { ...body, status }) : callApi("POST", path, createdSchema, body);
        }}
      />
    </>
  );
}
