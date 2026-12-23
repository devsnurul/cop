"use client";

import { documentFieldsSchema, documentSchema, doneSchema, downloadLinkSchema, MAX_FILE_BYTES, type Document } from "@cop/contracts";
import { useState, type FormEvent, type ReactNode } from "react";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
import { ActionButton, Disclosure, Failure, formatDate, Loaded, SaveForm, useSave } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiFailure, callApi } from "@/lib/api";

export const KINDS: Record<Document["kind"], string> = { identity: "Identity", agreement: "Agreement", organization: "Organization", other: "Other" };
const reviewForm = z.object({ result: z.enum(["verified", "rejected"]), reason: z.string() });
const LIMIT = `PDF, PNG or JPEG, up to ${MAX_FILE_BYTES / 1024 / 1024} MB.`;

/** Uses FormData directly, because the browser holds the file. */
function UploadForm({ path, children, submitLabel }: { path: string; children?: ReactNode; submitLabel: string }) {
  const save = useSave();
  const [uploads, setUploads] = useState(0);
  const upload = useMutation({
    mutationFn: (data: FormData) => {
      const file = data.get("file");
      if (!(file instanceof File) || file.size === 0 || file.size > MAX_FILE_BYTES) throw new ApiFailure("FILE_SIZE", `Choose a file. ${LIMIT}`);
      return save(() => callApi("POST", path, z.unknown(), data));
    },
    onSuccess: () => setUploads(uploads + 1),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    upload.mutate(new FormData(event.currentTarget));
  };
  return (
    <form key={uploads} className="space-y-3" onSubmit={submit}>
      {upload.isSuccess && <p role="status">Uploaded.</p>}
      <Failure error={upload.error} />
      {children}
      <label className="grid gap-1 text-sm font-medium">
        File
        <Input name="file" type="file" required accept="application/pdf,image/png,image/jpeg" className="py-2" />
        <span className="text-muted-foreground font-normal">{LIMIT}</span>
      </label>
      <Button type="submit" size="sm" disabled={upload.isPending}>
        {upload.isPending ? "Uploading…" : submitLabel}
      </Button>
    </form>
  );
}

export function UploadDocument({ shareholderId }: { shareholderId?: string }) {
  const { organization } = useOrganization();
  const kinds = documentFieldsSchema.shape.kind.options.filter((k) => (k === "organization") !== Boolean(shareholderId));
  return (
    <Disclosure label="Upload a document">
      <UploadForm path={`/organizations/${organization.id}/documents`} submitLabel="Upload">
        {shareholderId && <input type="hidden" name="shareholderId" value={shareholderId} />}
        <label className="grid gap-1 text-sm font-medium">
          Title
          <Input name="title" required minLength={2} maxLength={200} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Kind
          <select name="kind" className="bg-background h-10 rounded-md border px-3">
            {kinds.map((kind) => (
              <option key={kind} value={kind}>
                {KINDS[kind]}
              </option>
            ))}
          </select>
        </label>
      </UploadForm>
    </Disclosure>
  );
}

export function useDocuments(shareholderId?: string) {
  return useOrgQuery(`/documents${shareholderId ? `?shareholderId=${shareholderId}` : ""}`, z.array(documentSchema));
}

export function DocumentList({ shareholderId }: { shareholderId?: string }) {
  const documents = useDocuments(shareholderId);
  return (
    <Loaded query={documents} empty="No documents you can see.">
      {(list) => (
        <>
          <p className="text-muted-foreground text-sm">Files are not scanned for viruses. Open only files you expect.</p>
          <ul className="divide-y">
            {list.map((document) => (
              <li key={document.id} className="space-y-3 py-4">
                <DocumentItem document={document} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Loaded>
  );
}

function DocumentItem({ document }: { document: Document }) {
  const { organization, can } = useOrganization();
  const path = `/organizations/${organization.id}/documents/${document.id}`;
  const canReview = can(document.kind === "identity" ? "identity_document.verify" : "document.verify");
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{document.title}</h3>
        <Badge variant="outline">{KINDS[document.kind]}</Badge>
      </div>
      <ul className="space-y-3 border-l pl-3 text-sm">
        {document.versions.map((v) => (
          <li key={v.version} className="space-y-2">
            <p className="break-words">
              Version {v.version}: {v.fileName}, {Math.ceil(v.size / 1024)} KB. Uploaded by {v.uploadedByName}, {formatDate(v.at)}.{" "}
              {v.review ? (v.review.result === "verified" ? "Verified." : `Rejected: ${v.review.reason}`) : "Not checked yet."}
            </p>
            <ActionButton
              label={`Download version ${v.version}`}
              run={async () => {
                const { url } = await callApi("POST", `${path}/versions/${v.version}/download-link`, downloadLinkSchema);
                window.location.assign(url);
              }}
            />
            {canReview && !v.review && (
              <Disclosure label={`Check version ${v.version}`}>
                <SaveForm
                  schema={reviewForm}
                  submitLabel="Save"
                  done="Saved."
                  fields={[
                    { name: "result", label: "Result", options: [{ value: "verified", label: "Verified" }, { value: "rejected", label: "Rejected" }] },
                    { name: "reason", label: "Reason", hint: "Needed when you reject it." },
                  ]}
                  onSubmit={(values) => callApi("POST", `${path}/versions/${v.version}/review`, doneSchema, values)}
                />
              </Disclosure>
            )}
          </li>
        ))}
      </ul>
      {can("document.create") && (
        <Disclosure label="Upload a new version">
          <UploadForm path={`${path}/versions`} submitLabel="Upload new version" />
        </Disclosure>
      )}
    </>
  );
}
