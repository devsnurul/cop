"use client";

import { documentFieldsSchema, documentSchema, doneSchema, downloadLinkSchema, MAX_FILE_BYTES, type Document } from "@cop/contracts";
import { useState, type FormEvent, type ReactNode } from "react";
import { z } from "zod";
import { useMutation } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { ActionButton, Disclosure, Empty, Failure, formatDate, Loaded, SaveForm, useSave } from "@/components/app-ui";
import { Filters, matches, Pick, Search } from "@/components/filters";
import { notify } from "@/components/notice";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton, useClosePanel } from "@/components/panel";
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
  const close = useClosePanel();
  const upload = useMutation({
    mutationFn: (data: FormData) => {
      const file = data.get("file");
      if (!(file instanceof File) || file.size === 0 || file.size > MAX_FILE_BYTES) throw new ApiFailure("FILE_SIZE", `Choose a file. ${LIMIT}`);
      return save(() => callApi("POST", path, z.unknown(), data));
    },
    onSuccess: () => {
      close();
      notify("Uploaded.");
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    upload.mutate(new FormData(event.currentTarget));
  };
  return (
    <form className="space-y-4" onSubmit={submit}>
      <Failure error={upload.error} />
      {children}
      <label className="grid gap-1 text-sm font-medium">
        File
        <Input name="file" type="file" required accept="application/pdf,image/png,image/jpeg" className="h-auto py-2" />
        <span className="text-muted-foreground font-normal">{LIMIT}</span>
      </label>
      <Button type="submit" className="min-w-32" disabled={upload.isPending}>
        {upload.isPending ? "Uploading…" : submitLabel}
      </Button>
    </form>
  );
}

export function UploadDocument({ shareholderId }: { shareholderId?: string }) {
  const { organization } = useOrganization();
  const kinds = documentFieldsSchema.shape.kind.options.filter((k) => (k === "organization") !== Boolean(shareholderId));
  return (
    <PanelButton label="Upload a document" icon={Upload}>
      <p className="text-sm">Someone else checks it after you upload it. Every version is kept.</p>
      <UploadForm path={`/organizations/${organization.id}/documents`} submitLabel="Upload">
        {shareholderId && <input type="hidden" name="shareholderId" value={shareholderId} />}
        <label className="grid gap-1 text-sm font-medium">
          Title
          <Input name="title" required minLength={2} maxLength={200} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Kind
          <select name="kind" className="bg-card h-10 rounded-md border px-3 text-base font-normal">
            {kinds.map((kind) => (
              <option key={kind} value={kind}>
                {KINDS[kind]}
              </option>
            ))}
          </select>
        </label>
      </UploadForm>
    </PanelButton>
  );
}

export function useDocuments(shareholderId?: string) {
  return useOrgQuery(`/documents${shareholderId ? `?shareholderId=${shareholderId}` : ""}`, z.array(documentSchema));
}

export function DocumentList({ shareholderId, filters = false }: { shareholderId?: string; filters?: boolean }) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("");
  const [state, setState] = useState("");
  const documents = useDocuments(shareholderId);
  return (
    <Loaded query={documents} empty="No documents you can see.">
      {(list) => {
        const found = list.filter((d) => (!kind || d.kind === kind) && (!state || stateOf(d) === state) && matches(d.title, search));
        return (
          <>
            {filters && (
              <Filters>
                <Search label="Search by title" value={search} onChange={setSearch} />
                <Pick label="Kind" value={kind} onChange={setKind} options={[{ value: "", label: "All" }, ...Object.entries(KINDS).map(([value, label]) => ({ value, label }))]} />
                <Pick label="Check" value={state} onChange={setState} options={[{ value: "", label: "All" }, ...Object.entries(STATES).map(([value, s]) => ({ value, label: s.label }))]} />
              </Filters>
            )}
            {!filters && <p className="text-muted-foreground text-sm">Files are not scanned for viruses. Open only what you expect.</p>}
            {found.length === 0 && <Empty>Nothing matches these filters.</Empty>}
            <ul className="divide-y">
              {found.map((document) => (
                <li key={document.id} className="py-4">
                  <DocumentItem document={document} />
                </li>
              ))}
            </ul>
          </>
        );
      }}
    </Loaded>
  );
}

type State = "open" | "verified" | "rejected";
const STATES: Record<State, { label: string; variant: "warning" | "success" | "destructive" }> = {
  open: { label: "Not checked", variant: "warning" }, verified: { label: "Checked", variant: "success" }, rejected: { label: "Rejected", variant: "destructive" },
};
const newestOf = (document: Document) => document.versions.reduce((newest, v) => (v.version > newest.version ? v : newest));
const stateOf = (document: Document): State => newestOf(document).review?.result ?? "open";

function DocumentItem({ document }: { document: Document }) {
  const { organization, can } = useOrganization();
  const path = `/organizations/${organization.id}/documents/${document.id}`;
  const canReview = can(document.kind === "identity" ? "identity_document.verify" : "document.verify");
  const newest = newestOf(document);
  const older = document.versions.filter((v) => v !== newest).sort((a, b) => b.version - a.version);
  const state = STATES[stateOf(document)];
  const about = (v: Version) => `${document.title}, version ${v.version}`;
  const download = (v: Version) => (
    <ActionButton
      label="Download"
      about={about(v)}
      run={async () => {
        const { url } = await callApi("POST", `${path}/versions/${v.version}/download-link`, downloadLinkSchema);
        window.location.assign(url);
      }}
    />
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="font-medium break-words">{document.title}</h3>
          <Origin version={newest} kind={KINDS[document.kind]} />
        </div>
        <Badge variant={state.variant}>{state.label}</Badge>
      </div>
      {newest.review?.result === "rejected" && <p className="text-sm break-words">Rejected: {newest.review.reason}</p>}
      <div className="flex flex-wrap items-start gap-2">
        {download(newest)}
        {canReview && !newest.review && (
          <PanelButton label="Check" about={document.title} title={`Check ${document.title}`}>
            <p className="text-sm">Download the file and read it first. Your answer can&apos;t be changed, and you can&apos;t check a file you uploaded yourself.</p>
            <SaveForm
              schema={reviewForm}
              submitLabel="Save"
              done="Saved."
              fields={[
                { name: "result", label: "Result", options: [{ value: "verified", label: "It is right" }, { value: "rejected", label: "Reject it" }] },
                { name: "reason", label: "Reason", hint: "Needed when you reject it.", multiline: true },
              ]}
              onSubmit={(values) => callApi("POST", `${path}/versions/${newest.version}/review`, doneSchema, values)}
            />
          </PanelButton>
        )}
        {can("document.create") && <PanelButton label="New version" about={document.title} title={`New version of ${document.title}`}><UploadForm path={`${path}/versions`} submitLabel="Upload" /></PanelButton>}
      </div>
      {older.length > 0 && (
        <Disclosure label={older.length === 1 ? "1 older version" : `${older.length} older versions`}>
          <ul className="divide-y">
            {older.map((v) => (
              <li key={v.version} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <Origin version={v} />
                  <p className="text-sm">{v.review ? (v.review.result === "verified" ? "Checked" : `Rejected: ${v.review.reason}`) : "Not checked"}</p>
                </div>
                {download(v)}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  );
}

type Version = Document["versions"][number];
const Origin = ({ version: v, kind }: { version: Version; kind?: string }) => (
  <p className="text-muted-foreground text-sm break-words">{kind && `${kind}. `}Version {v.version}, {Math.ceil(v.size / 1024)} KB, by {v.uploadedByName}, {formatDate(v.at)}</p>
);
