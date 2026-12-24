"use client";

import { parseBankCsv } from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { ActionButton } from "@/components/app-ui";
import { ChooseFile, Unused, type ChosenFile } from "@/components/upload";
import { ApiFailure, callApi } from "@/lib/api";

export function Import({ accountId, path }: { accountId: string; path: string }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<ChosenFile | null>(null);
  const [result, setResult] = useState("");
  // Read before sending, so the person sees which columns are left out.
  const parsed = parseBankCsv(file?.rows ?? text);
  const send = async () => {
    setResult("");
    if ("error" in parsed) throw new ApiFailure("UNREADABLE", parsed.error);
    let added = 0;
    // The API takes 500 lines at a time. Sending the same file again adds nothing twice.
    for (let i = 0; i < parsed.lines.length; i += 500) {
      const reply = await callApi("POST", `${path}/import`, z.object({ added: z.number() }), { lines: parsed.lines.slice(i, i + 500).map((l) => ({ accountId, ...l })) });
      added += reply.added;
    }
    setText("");
    setFile(null);
    setResult(`${added} added. ${parsed.lines.length - added} were already here.`);
  };
  return (
    <>
      <p className="text-sm">Columns: date, description, amount. Money that left the account is negative, such as -5000.</p>
      <ChooseFile
        sample={["Date,Description,Amount", "2026-01-31,Deposit,5000", "2026-02-01,Bank charge,-115"]} name="bank-statement"
        onChoose={(chosen) => {
          setFile(chosen);
          setResult("");
        }}
      />
      {file && ("error" in parsed ? <p role="alert" className="text-destructive text-sm">{parsed.error}</p> : <><p role="status" className="text-sm font-medium">{parsed.lines.length} {parsed.lines.length === 1 ? "line is" : "lines are"} ready.</p><Unused columns={parsed.unused} /></>)}
      {!file && <label className="grid gap-1 text-sm">
        Or paste the lines
        <textarea rows={5} className="bg-background rounded-md border p-2 font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} />
      </label>}
      {result && <p role="status" className="text-success text-sm font-medium">{result}</p>}
      <ActionButton label="Add these lines" primary run={send} />
    </>
  );
}
