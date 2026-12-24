"use client";

import { CircleCheck } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

let text = "";
const listeners = new Set<() => void>();
/** Says that something worked, at the bottom of the page. For when the form that did it is gone. */
export function notify(message: string) {
  text = message;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function Notice() {
  const message = useSyncExternalStore(subscribe, () => text, () => "");
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => notify(""), 6000);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-6 z-50 flex justify-center">
      {message && (
        <p className="pop bg-foreground text-background flex items-center gap-2.5 rounded-lg px-4 py-3 text-sm font-medium shadow-xl shadow-black/20">
          <CircleCheck aria-hidden className="size-4 shrink-0" /> {message}
        </p>
      )}
    </div>
  );
}
