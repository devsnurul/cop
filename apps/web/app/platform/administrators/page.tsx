"use client";

import { platformAdministratorSchema } from "@cop/contracts";
import Link from "next/link";
import { z } from "zod";
import { formatDate, Loaded, Section } from "@/components/app-ui";
import { ReasonPanel, StatusBadge, usePlatform } from "@/components/platform";
import { Button } from "@/components/ui/button";
import { Table } from "@/components/ui/data";
import { useMe } from "@/lib/session";

export default function Page() {
  const administrators = usePlatform("/administrators", z.array(platformAdministratorSchema));
  const me = useMe().data?.id;
  return (
    <Section title="Current administrators" about="To add someone, open the person under Users and choose Make administrator." action={<Button asChild size="sm"><Link href="/platform/users" prefetch={false}>Find a user</Link></Button>}>
      <Loaded query={administrators}>
        {(list) => (
          <>
            <Table
              text
              head={["Name", "2FA", "Since", "Account", ""]}
              keys={list.map((a) => a.userId)}
              rows={list.map((a) => [
                <Link key="name" prefetch={false} href={`/platform/users?id=${a.userId}`} className="group block">
                  <span className="font-medium underline-offset-4 group-hover:underline">{a.name}{a.userId === me && " (you)"}</span>
                  <span className="text-muted-foreground block text-xs font-normal break-all">{a.email}</span>
                </Link>,
                a.mfaEnabled ? "On" : "Off", formatDate(a.since), <StatusBadge key="status" status={a.status} />,
                list.length > 1 ? (
                  <ReasonPanel key="remove" label="Remove" about={a.name} title={`Remove ${a.userId === me ? "yourself" : a.name} as administrator`} note={a.userId === me ? "You lose this panel at once, and only another administrator can give it back." : "The person loses this panel at once. Their own account and organizations don't change."} done="Removed." path={`/administrators/${a.userId}/remove`} />
                ) : null,
              ])}
            />
            {list.length === 1 && <p className="text-sm">You are the only administrator. A second one can help if you lose access, and 2FA resets need two.</p>}
            {list.some((a) => !a.mfaEnabled) && <p className="text-muted-foreground text-sm">2FA is optional. For administrators we recommend it, because this panel can lock anyone out.</p>}
          </>
        )}
      </Loaded>
    </Section>
  );
}
