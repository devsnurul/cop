"use client";

import { Megaphone, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useAnnouncements } from "@/lib/session";

const KEY = "announcements-closed";
const closedBefore = () => {
  try {
    return (localStorage.getItem(KEY) ?? "").split(" ");
  } catch {
    return [];
  }
};

/** What the platform tells this person now, above every private page until they close it. */
export function Announcements() {
  const current = useAnnouncements(true).data;
  const [closed, setClosed] = useState(closedBefore);
  const shown = current?.filter((a) => !closed.includes(a.id)) ?? [];
  if (!current || shown.length === 0) return null;
  const close = (id: string) => {
    // Announcements that ended are forgotten here, so this never grows.
    const next = [...closed.filter((c) => current.some((a) => a.id === c)), id];
    try {
      localStorage.setItem(KEY, next.join(" "));
    } catch {
      // The browser blocks storage, so it comes back on the next visit.
    }
    setClosed(next);
  };
  return (
    <ul aria-label="Announcements" className="bg-secondary text-secondary-foreground divide-secondary-foreground/15 divide-y border-b print:hidden">
      {shown.map((a) => (
        <li key={a.id} className="mx-auto flex max-w-5xl items-start gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Megaphone aria-hidden className="mt-1 size-4 shrink-0" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold break-words">{a.title}</p>
            <p className="break-words whitespace-pre-wrap">{a.body}</p>
          </div>
          <Button variant="ghost" size="icon-sm" className="hover:bg-secondary-foreground/10 hover:text-current" aria-label={`Close: ${a.title}`} onClick={() => close(a.id)}><X aria-hidden /></Button>
        </li>
      ))}
    </ul>
  );
}
