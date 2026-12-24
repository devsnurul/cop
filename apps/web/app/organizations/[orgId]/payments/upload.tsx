"use client";

import { commitmentSchema, CONTRIBUTION_UPLOAD_HEAD, fundSchema, parseContributions, shareholderSchema } from "@cop/contracts";
import { FileUp } from "lucide-react";
import { z } from "zod";
import { Loaded } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { RequestUpload } from "@/components/upload";
import { todayIn } from "@/lib/dates";

export const UploadContributions = () => <PanelButton label="Upload payments" title="Upload money paid in from a file" icon={FileUp} size="default" wide><Contributions /></PanelButton>;

const quoted = (text: string) => `"${text.replaceAll('"', '""')}"`;

function Contributions() {
  const { organization } = useOrganization();
  const today = todayIn(organization.timezone);
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema));
  const funds = useOrgQuery("/funds", z.array(fundSchema));
  const commitments = useOrgQuery("/commitments", z.array(commitmentSchema));
  return (
    <Loaded query={shareholders}>
      {(all) => (
        <Loaded query={funds} empty="There is no fund yet. Create one first.">
          {(pools) => (
            <Loaded query={commitments}>
              {(owed) => {
                const people = all.filter((s) => s.status === "active").map((s) => ({ id: s.id, name: s.legalName }));
                return (
                  <RequestUpload
                    about="Money that shareholders already paid into a fund. Everyone can pay a different amount. It counts towards what they still owe, the oldest first."
                    head={CONTRIBUTION_UPLOAD_HEAD}
                    sample={[`${quoted(people[0]?.name ?? "Rahim Uddin")},${quoted(pools[0]?.name ?? "")},5000,${today},Bank transfer,BANK-1001`]}
                    name="contributions"
                    path="/contributions"
                    parse={(file) => parseContributions(file, today, people, pools, owed)}
                    toBody={({ date, ...value }) => ({ ...value, receivedOn: date, documentId: null })}
                  />
                );
              }}
            </Loaded>
          )}
        </Loaded>
      )}
    </Loaded>
  );
}
