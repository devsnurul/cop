"use client";

import { createdSchema, formatTaka, MAX_MONEY_LINES, type SheetFile, type Upload } from "@cop/contracts";
import { Download } from "lucide-react";
import { useId, useRef, useState } from "react";
import { ActionButton } from "@/components/app-ui";
import { add } from "@/components/figures";
import { Table } from "@/components/finance";
import { notify } from "@/components/notice";
import { useOrganization } from "@/components/organization";
import { useClosePanel } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiFailure, callApi, codeOf, messageOf } from "@/lib/api";
import { readSheetFile } from "@/lib/sheet";

export type ChosenFile = { rows: SheetFile; id: number };

/** An Excel or CSV file, and a sample with the right columns. `sample` is the lines of that sample. */
export function ChooseFile({ sample, name, onChoose }: { sample: string[]; name: string; onChoose: (file: ChosenFile | null) => void }) {
  const id = useId();
  const [note, setNote] = useState<{ text: string; wrong: boolean } | null>(null);
  const count = useRef(0);
  const choose = async (file: File | undefined) => {
    const mine = ++count.current;
    setNote(null);
    onChoose(null);
    if (!file) return;
    const read = await readSheetFile(file);
    if (mine !== count.current) return; // Another file was chosen while this one was read.
    if ("error" in read) return setNote({ text: read.error, wrong: true });
    if (read.sheet) setNote({ text: `This file has several sheets. Only "${read.sheet}" is used.`, wrong: false });
    onChoose({ rows: read.rows, id: mine });
  };
  // The mark at the start makes Excel read Bangla letters correctly.
  const href = `data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${sample.join("\r\n")}\r\n`)}`;
  return (
    <div className="space-y-3">
      <Button asChild size="sm" variant="outline"><a href={href} download={`${name}.csv`}><Download aria-hidden /> Get a sample file</a></Button>
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">Excel or CSV file</label>
        {/* Cleared on every click. Otherwise the browser reports nothing when a corrected file has the same name. */}
        <Input id={id} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-describedby={`${id}-hint`} className="h-auto py-2" onClick={(e) => { e.currentTarget.value = ""; }} onChange={(e) => void choose(e.target.files?.[0])} />
        <p id={`${id}-hint`} className="text-muted-foreground text-sm">From Google Sheets, use File, Download, Microsoft Excel. Headings can be in any order.</p>
      </div>
      {note && <p role={note.wrong ? "alert" : "status"} className={note.wrong ? "text-destructive text-sm" : "text-sm"}>{note.text}</p>}
    </div>
  );
}

export const Unused = ({ columns }: { columns: string[] }) => (columns.length > 0 ? <p className="text-warning text-sm">These columns are not used: {columns.join(", ")}.</p> : null);

/** The first lines that need a correction. */
export const Wrong = ({ rows }: { rows: { line: number; error: string | null }[] }) => (
  <ul className="space-y-1 text-sm">{rows.filter((r) => r.error).slice(0, 20).map((r) => <li key={r.line} className="break-words"><span className="font-medium">Line {r.line}.</span> {r.error}</li>)}</ul>
);

/** Answers that are about one line. After any other, such as a lost connection, sending stops. */
const STOPS = ["STEP_UP_REQUIRED", "UNREACHABLE", "UNAUTHENTICATED", "MFA_REQUIRED", "NOT_ALLOWED", undefined];
const ALREADY = ["ALREADY_RECORDED", "ALREADY_WAITING"];
type Answer = { kind: "sent" | "already" | "refused"; about: string };

const REFERENCE_HERE = "the reference is already here. If that is a different payment, give it its own reference.";

/** A file of things that need approval. Every line, or entry, becomes a request of its own, with the same checks as one typed by hand. */
export function RequestUpload<T extends object>({ about, head, sample, name, path, parse, toBody, unit = ["line", "lines"], because = REFERENCE_HERE }: {
  about: string; head: string[]; sample: string[]; name: string; path: string; parse: (file: SheetFile) => Upload<T>;
  /** What the API needs for one line. It may look something up first. */
  toBody: (value: T) => object | Promise<object>;
  /** What one request is called, and several. */
  unit?: [string, string];
  /** Why something counts as sent before. */
  because?: string;
}) {
  const { organization } = useOrganization();
  const close = useClosePanel();
  const [file, setFile] = useState<{ upload: Upload<T>; id: number } | null>(null);
  const [answers, setAnswers] = useState<Map<number, Answer>>(new Map());
  // Also here, because confirming who you are runs the same `send` again, and it must know what was sent.
  const known = useRef(answers);
  const keep = (next: Map<number, Answer>) => {
    known.current = next;
    setAnswers(next);
  };
  const choose = (chosen: ChosenFile | null) => {
    keep(new Map());
    setFile(chosen && { upload: parse(chosen.rows), id: chosen.id });
  };
  const rows = file?.upload.rows ?? [];
  const wrong = rows.filter((r) => r.error).length;
  const ready = rows.length > 0 && wrong === 0 && rows.length <= MAX_MONEY_LINES;
  const amounts = rows.flatMap((r) => (r.value && "amount" in r.value && typeof r.value.amount === "string" ? [r.value.amount] : []));
  const total = amounts.length > 0 ? `, ৳${formatTaka(add(amounts).toString())} together` : "";
  const count = (kind: Answer["kind"]) => [...answers.values()].filter((a) => a.kind === kind).length;
  const [sent, already, failed] = [count("sent"), count("already"), count("refused")];
  const problems = rows.map((r) => ({ line: r.line, error: answers.get(r.line)?.about || null }));

  const send = async () => {
    // One after another, because a payment depends on what the ones before it already cover.
    for (const { line, value } of rows) {
      if (!value || ["sent", "already"].includes(known.current.get(line)?.kind ?? "")) continue;
      try {
        await callApi("POST", `/organizations/${organization.id}${path}`, createdSchema, await toBody(value));
        keep(new Map(known.current).set(line, { kind: "sent", about: "" }));
      } catch (error) {
        const code = codeOf(error);
        if (STOPS.includes(code)) throw error;
        keep(new Map(known.current).set(line, { kind: ALREADY.includes(code ?? "") ? "already" : "refused", about: messageOf(error) }));
      }
    }
    // When a line was not sent, the panel stays open and says which one and why.
    if ([...known.current.values()].some((a) => a.kind !== "sent")) return;
    close();
    notify(`${rows.length} sent for approval.`);
  };

  return (
    <>
      <p className="text-sm">{about} Columns: {head.join(", ").toLowerCase()}. Each {unit[0]} waits until someone else approves it. A file can have {MAX_MONEY_LINES} {unit[1]}.</p>
      <ChooseFile sample={[head.join(","), ...sample]} name={name} onChoose={choose} />
      {file && rows.length === 0 && <p role="alert" className="text-destructive text-sm">There are no lines in this file.</p>}
      {rows.length > 0 && (
        <>
          <Unused columns={file?.upload.unused ?? []} />
          <p role="status" className={ready && failed + already === 0 ? "text-sm font-medium" : "text-destructive text-sm font-medium"}>
            {rows.length > MAX_MONEY_LINES ? `This file has ${rows.length} ${unit[1]}. Split it into files of ${MAX_MONEY_LINES}.`
              : wrong > 0 ? `${wrong} of ${rows.length} ${unit[1]} need a correction. Change the file and choose it again. Nothing was sent yet.`
              : answers.size > 0 ? `${sent} of ${rows.length} sent.${already > 0 ? ` ${already} not sent, because ${because}` : ""}${failed > 0 ? ` ${failed} could not be sent. Correct them in the file and choose it again. What was sent is not sent twice.` : ""}`
              : `${rows.length} ${rows.length === 1 ? `${unit[0]} is` : `${unit[1]} are`} ready${total}. Check them before you send them.`}
          </p>
          <Wrong rows={wrong > 0 ? rows : problems} />
          {ready && sent + already < rows.length && <ActionButton key={file?.id} label={failed > 0 ? "Try the rest again" : answers.size > 0 ? "Send the rest" : "Send for approval"} primary run={send} />}
          <Table text head={head} rows={rows.slice(0, MAX_MONEY_LINES).flatMap((r) => [r.shown, ...(r.more ?? [])])} />
        </>
      )}
    </>
  );
}

/** For `toBody`, when it finds that a line was sent before. */
export const alreadyHere = (message: string) => new ApiFailure("ALREADY_RECORDED", message);
/** For `toBody`, when a line can't be sent and the others can. */
export const lineFailure = (message: string) => new ApiFailure("LINE", message);
