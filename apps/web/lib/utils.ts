import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Keeps the order. Map.groupBy does the same, but phones from before 2024 don't have it. */
export function groupBy<T, K>(items: readonly T[], keyOf: (item: T) => K): [K, T[]][] {
  const groups = new Map<K, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return [...groups];
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
