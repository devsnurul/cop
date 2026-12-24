"use client";

import { Search, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Initial } from "@/components/brand";
import { useIds } from "@/lib/path";
import { useOrganizations } from "@/lib/session";
import { cn } from "@/lib/utils";

type Item = { href: string; label: string; about?: string; icon?: LucideIcon };

/** Jumps to a page or another organization. Focus stays in the box, and the arrow keys move the choice. */
export function CommandPalette({ pages, onClose }: { pages: Item[]; onClose: () => void }) {
  const router = useRouter();
  const id = useId();
  const { orgId } = useIds();
  const dialog = useRef<HTMLDialogElement>(null);
  const organizations = useOrganizations();
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    // Braces matter: some browsers return a promise here, and React would call it to clean up.
    void document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [id, at]);

  const others: Item[] = (organizations.data ?? []).filter((o) => o.id !== orgId).map((o) => ({ href: `/organizations/${o.id}`, label: o.name, about: "Open this organization" }));
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (value: string) => words.every((word) => value.toLowerCase().includes(word));
  // A page named like the text comes before a page that only mentions it.
  const items = [...pages, ...others].filter((i) => matches(`${i.label} ${i.about ?? ""}`)).sort((a, b) => Number(matches(b.label)) - Number(matches(a.label)));
  const go = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    router.push(item.href);
  };

  return (
    <dialog
      ref={dialog}
      aria-label="Go to a page"
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && onClose()}
      className="bg-card text-card-foreground mx-auto mt-[12vh] w-[calc(100vw-2rem)] max-w-xl overflow-hidden rounded-xl border shadow-2xl shadow-black/20"
    >
      <div className="flex items-center gap-3 border-b px-4">
        <Search aria-hidden className="text-muted-foreground size-4 shrink-0" />
        <input
          autoFocus
          role="combobox"
          aria-label="Page or organization"
          aria-expanded
          aria-controls={`${id}-list`}
          aria-activedescendant={items[at] ? `${id}-${at}` : undefined}
          placeholder="Page or organization"
          autoComplete="off"
          className="h-14 min-w-0 flex-1 bg-transparent text-lg outline-none"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setAt(0);
          }}
          onKeyDown={(event) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (step && items.length > 0) setAt((at + step + items.length) % items.length);
            else if (event.key === "Enter") go(items[at]);
            else return;
            event.preventDefault();
          }}
        />
      </div>
      <ul id={`${id}-list`} role="listbox" aria-label="Pages" className="max-h-80 overflow-y-auto p-1.5">
        {items.map((item, i) => (
          <li
            key={item.href}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === at}
            onMouseMove={() => setAt(i)}
            onClick={() => go(item)}
            className={cn("flex cursor-pointer items-center gap-3 rounded-md px-3 py-2", i === at && "bg-accent")}
          >
            {item.icon ? <item.icon aria-hidden className="text-muted-foreground size-4 shrink-0" /> : <Initial name={item.label} className="-mx-1 size-6 rounded-md text-xs" />}
            <span className="shrink-0 text-sm font-medium">{item.label}</span>
            <span className="text-muted-foreground min-w-0 flex-1 truncate text-right text-xs max-sm:hidden">{item.about}</span>
          </li>
        ))}
      </ul>
      {items.length === 0 && <p role="status" className="text-muted-foreground px-4 pb-5 text-sm">Nothing matches &quot;{text}&quot;.</p>}
      <p aria-hidden className="text-muted-foreground flex gap-4 border-t px-4 py-2 text-xs max-sm:hidden">
        <span>↑ ↓ to move</span><span>Enter to open</span><span>Esc to close</span>
      </p>
    </dialog>
  );
}
