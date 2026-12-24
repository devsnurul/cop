import { createContext, use, useEffect, useId, useSyncExternalStore, type ReactNode } from "react";

/**
 * iOS shows a second sheet only when it is inside the first one. A check can be needed while any sheet is open,
 * so the sheet on top draws it, or the page when none is open.
 */
const Over = createContext<ReactNode>(null);
let open: string[] = [];
const listeners = new Set<() => void>();
const change = (next: string[]) => {
  open = next;
  listeners.forEach((tell) => tell());
};
const useTop = () => useSyncExternalStore((tell) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
}, () => open.at(-1));

export function OverSheets({ over, children }: { over: ReactNode; children: ReactNode }) {
  const top = useTop();
  return <><Over value={over}>{children}</Over>{top === undefined && over}</>;
}

/** What this sheet must draw above itself. */
export function useOver(): ReactNode {
  const [id, over, top] = [useId(), use(Over), useTop()];
  // The check is a sheet too, and has nothing above it.
  const isCheck = use(InCheck);
  useEffect(() => {
    if (isCheck) return;
    change([...open, id]);
    return () => change(open.filter((o) => o !== id));
  }, [id, isCheck]);
  return !isCheck && top === id ? over : null;
}
export const InCheck = createContext(false);
