"use client";

import { committeeEndSchema, committeePostSchema, createdSchema, doneSchema, personSchema } from "@cop/contracts";
import { Plus } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { Loaded, SaveForm, Section } from "@/components/app-ui";
import { Choose, chosen } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Table } from "@/components/ui/data";
import { callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

type Post = z.output<typeof committeePostSchema>;
const postForm = z
  .object({ title: z.string().trim().min(2, "Enter at least 2 characters."), personId: chosen("Choose a person."), startsOn: z.iso.date("Choose a date."), endsOn: z.union([z.literal(""), z.iso.date("Choose a date.")]) })
  .refine((v) => v.endsOn === "" || v.endsOn >= v.startsOn, { path: ["endsOn"], message: "The end can't be before the start." });

export default function Page() {
  const { organization, can, canAll } = useOrganization();
  const posts = useOrgQuery("/committee", z.array(committeePostSchema));
  const today = todayIn(organization.timezone);
  const manage = can("committee.manage");
  const name = (p: Post) => (canAll("person.read") ? <Link key="name" href={`/organizations/${organization.id}/people/${p.personId}`} prefetch={false} className="underline-offset-4 hover:underline">{p.personName}</Link> : p.personName);
  return (
    <Loaded query={posts}>
      {(all) => {
        // Someone who is elected but has not started yet belongs with the current ones.
        const now = all.filter((p) => p.current || p.startsOn > today);
        const past = all.filter((p) => !now.includes(p)).sort((a, b) => (b.endsOn ?? "").localeCompare(a.endsOn ?? ""));
        return (
          <>
            <Section title="Current committee" action={manage && can("person.read") ? <AddPost today={today} /> : undefined}>
              <Loaded query={{ ...posts, data: now }} empty={manage ? "Nobody holds a post now. Use Add a post for the president, the secretary and the others." : "Nobody holds a post now."}>
                {() => (
                  <Table
                    text
                    head={["Post", "Name", "Since", "Until", ...(manage ? [""] : [])]}
                    keys={now.map((p) => p.id)}
                    rows={now.map((p) => [
                      <span key="post" className="font-medium">{p.title}</span>, name(p),
                      p.startsOn > today ? <Badge key="since" variant="secondary">From {formatDay(p.startsOn)}</Badge> : formatDay(p.startsOn),
                      p.endsOn && formatDay(p.endsOn),
                      ...(manage ? [<EndTerm key="end" post={p} today={today} />] : []),
                    ])}
                  />
                )}
              </Loaded>
            </Section>
            {past.length > 0 && (
              <Section title="Past terms">
                <Table text head={["Post", "Name", "From", "To"]} keys={past.map((p) => p.id)} rows={past.map((p) => [<span key="post" className="font-medium">{p.title}</span>, name(p), formatDay(p.startsOn), p.endsOn && formatDay(p.endsOn)])} />
              </Section>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

const EndTerm = ({ post: p, today }: { post: Post; today: string }) => {
  const { organization } = useOrganization();
  return (
    <PanelButton label="End term" about={`${p.title}, ${p.personName}`} title={`End the term of ${p.personName}`}>
      <p className="text-sm">After this day the term moves to Past terms and stays there. For a new person, add the post again.</p>
      <SaveForm
        schema={committeeEndSchema}
        submitLabel="End term"
        done="Saved. The term ends on that day."
        fields={[{ name: "endsOn", label: "Last day", type: "date", value: p.startsOn > today ? p.startsOn : today }]}
        onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/committee/${p.id}/end`, doneSchema, values)}
      />
    </PanelButton>
  );
};

function AddPost({ today }: { today: string }) {
  return <PanelButton label="Add a post" icon={Plus} variant="default"><PostForm today={today} /></PanelButton>;
}

function PostForm({ today }: { today: string }) {
  const { organization } = useOrganization();
  const people = useOrgQuery("/people", z.array(personSchema));
  return (
    <Loaded query={people} empty="Nobody is in the member register yet. Add people there first.">
      {(list) => (
        <SaveForm
          schema={postForm}
          submitLabel="Add"
          done="The post is added."
          fields={[
            { name: "title", label: "Post", hint: "Such as President, General secretary or Treasurer." },
            { name: "personId", label: "Person", search: "Search by name or number", options: [Choose, ...list.filter((p) => p.status === "active").map((p) => ({ value: p.id, label: `${p.name} (${p.memberNo})` }))] },
            { name: "startsOn", label: "First day", type: "date", value: today },
            { name: "endsOn", label: "Last day, if you know it", type: "date" },
          ]}
          onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/committee`, createdSchema, { ...values, endsOn: values.endsOn || null })}
        />
      )}
    </Loaded>
  );
}
