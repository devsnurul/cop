"use client";

import { Section } from "@/components/app-ui";
import { DocumentList, UploadDocument } from "@/components/documents";
import { useOrganization } from "@/components/organization";

export default function Page() {
  const { can } = useOrganization();
  return (
    <Section title="Files" about="Files are not scanned for viruses. Open only what you expect." action={can("document.create") && can("member.read") ? <UploadDocument /> : undefined}>
      <DocumentList filters />
    </Section>
  );
}
