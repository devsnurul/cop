"use client";

import { memberSchema, parseShareholders, SHAREHOLDER_UPLOAD_HEAD, type Shareholder } from "@cop/contracts";
import { FileUp } from "lucide-react";
import { z } from "zod";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { alreadyHere, RequestUpload } from "@/components/upload";

export const UploadShareholders = ({ list }: { list: Shareholder[] }) => <PanelButton label="Upload a file" title="Register shareholders from a file" icon={FileUp} wide><People list={list} /></PanelButton>;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function People({ list }: { list: Shareholder[] }) {
  const { can } = useOrganization();
  const members = useOrgQuery("/memberships", z.array(memberSchema), can("member.read"));
  if (members.isLoading) return <p role="status" className="text-sm">Loading…</p>;
  return (
    <RequestUpload
      about="This gives nobody shares or units. These details can't be changed later, so check them first. Format the ID number column as Text, because Excel changes long numbers. The ID number and the member email can be empty."
      head={SHAREHOLDER_UPLOAD_HEAD}
      sample={["Rahim Uddin,Person,,", "Example Traders Ltd,Company,,"]}
      name="shareholders"
      path="/shareholders"
      unit={["person or company", "people and companies"]}
      because="the name is already in the register. Register a different person with the same name by hand."
      parse={(file) => parseShareholders(file, (members.data ?? []).filter((m) => m.status === "active"))}
      toBody={(value) => {
        // The register also holds the ones that still wait for approval.
        if (list.some((s) => s.status !== "rejected" && same(s.legalName, value.legalName))) throw alreadyHere(`${value.legalName} is already in the register.`);
        return value;
      }}
    />
  );
}
