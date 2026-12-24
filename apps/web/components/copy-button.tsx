"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  const copy = () => navigator.clipboard.writeText(text).then(() => setState("copied"), () => setState("failed"));
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" onClick={() => void copy()}>{state === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />} {label}</Button>
      <span role="status" className="text-muted-foreground text-sm">{state === "copied" ? "Copied" : state === "failed" ? "Select the text and copy it yourself." : ""}</span>
    </span>
  );
}
