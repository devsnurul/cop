"use client";

import { parseBankCsv } from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { ActionButton } from "@/components/app-ui";
import { Input } from "@/components/ui/input";
import { ApiFailure, callApi } from "@/lib/api";

export function Import({ accountId, path }: { accountId: string; path: string }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const send = async () => {
    setResult("");
    const parsed = parseBankCsv(text);
    if ("error" in parsed) throw new ApiFailure("UNREADABLE", parsed.error);
    let added = 0;
    // The API takes 500 lines at a time. Sending the same file again adds nothing twice.
    for (let i = 0; i < parsed.lines.length; i += 500) {
      const reply = await callApi("POST", `${path}/import`, z.object({ added: z.number() }), { lines: parsed.lines.slice(i, i + 500).map((l) => ({ accountId, ...l })) });
      added += reply.added;
    }
    setText("");
    setResult(`${added} added. ${parsed.lines.length - added} were already here.`);
  };
  return (
    <>
      <p className="text-sm">Choose a CSV file with three columns: date (2026-01-31), description, amount. Money that left the account is negative, such as -5000.</p>
      <Input type="file" accept=".csv,text/csv" aria-label="CSV file" className="h-auto py-2" onChange={(e) => void e.target.files?.[0]?.text().then(setText)} />
      <label className="grid gap-1 text-sm">
        Or paste the lines
        <textarea rows={5} className="bg-background rounded-md border p-2 font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {result && <p role="status" className="text-success text-sm font-medium">{result}</p>}
      <ActionButton label="Add these lines" primary run={send} />
    </>
  );
}
