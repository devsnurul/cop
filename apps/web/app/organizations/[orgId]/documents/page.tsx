"use client";

import { Section } from "@/components/app-ui";
import { DocumentList, UploadDocument } from "@/components/documents";
import { useOrganization } from "@/components/organization";

export default function Page() {
  const { can } = useOrganization();
  return (
    <Section title="Documents">
      <DocumentList />
      {can("document.create") && can("member.read") && <UploadDocument />}
    </Section>
  );
}
