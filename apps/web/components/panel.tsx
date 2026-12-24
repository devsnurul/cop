"use client";

import { X, type LucideIcon } from "lucide-react";
import { createContext, use, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { forgetDraft, returned } from "@/lib/keep";
import { cn } from "@/lib/utils";

/** The full name of the panel around this one. */
const Around = createContext("");
const Close = createContext(() => {});
/** Closes the panel around the caller, for when its work is done. SaveForm does this by itself. */
export const useClosePanel = () => use(Close);

/** A sheet from the right, and the whole screen on a phone. The browser keeps focus inside and gives it back when it closes. */
function Panel({ name, title, wide, onClose, children }: { name: string; title: string; wide: boolean; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      aria-label={name}
      // React also calls this when a panel opened from inside this one closes.
      onClose={(event) => event.target === event.currentTarget && onClose()}
      // A panel can be opened from a table cell, so what a cell sets for its text is undone here.
      className={cn("bg-card text-card-foreground m-0 ml-auto h-dvh max-h-none w-full max-w-none scroll-pt-20 overflow-y-auto overscroll-contain text-left text-base font-normal whitespace-normal shadow-2xl sm:border-l", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}
    >
      <div className="bg-card sticky top-0 z-10 flex items-start justify-between gap-4 border-b px-4 py-3 sm:px-6">
        <h2 className="min-w-0 py-1 text-lg leading-snug font-semibold break-words">{title}</h2>
        <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={() => dialog.current?.close()}><X aria-hidden className="size-5" /></Button>
      </div>
      <div className="space-y-5 px-4 py-5 sm:px-6"><Close value={() => dialog.current?.close()}>{children}</Close></div>
    </dialog>
  );
}

export type PanelButtonProps = Pick<ComponentProps<typeof Button>, "variant" | "size" | "className"> & {
  label: string;
  /** Tells buttons with the same label apart. Shown only to screen readers. */
  about?: string | undefined;
  title?: string | undefined;
  icon?: LucideIcon | undefined;
  wide?: boolean;
};

/** A button that opens its content in a panel. The content exists only while the panel is open, so a form always starts fresh. */
export function PanelButton({ label, about, title = label, icon: Icon, wide = false, variant = "outline", size = "sm", className, children }: PanelButtonProps & { children: ReactNode }) {
  const around = use(Around);
  const name = [...new Set([around, title, about])].filter(Boolean).join(", ");
  // Someone who had to leave for Google comes back to the panel they were in, with their text (see lib/keep.ts).
  const [open, setOpen] = useState(() => {
    const last = returned()?.draft?.panel;
    return last === name || last?.startsWith(`${name}, `) === true;
  });
  return (
    <div className="contents">
      <Button type="button" variant={variant} size={size} className={className} aria-haspopup="dialog" data-opens={name} onClick={() => setOpen(true)}>
        {Icon && <Icon aria-hidden />}
        {label}
        {about && <span className="sr-only">, {about}</span>}
      </Button>
      {open && <Panel name={name} title={title} wide={wide} onClose={() => { forgetDraft(); setOpen(false); }}><Around value={name}>{children}</Around></Panel>}
    </div>
  );
}
