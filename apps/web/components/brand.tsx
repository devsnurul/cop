import { SITE_NAME } from "@/lib/site";
import { cn } from "@/lib/utils";

/** A dovetail joint: two separate pieces that hold each other as one. `apart` pulls them open, for something that is not there yet. */
export function Mark({ apart = false, className }: { apart?: boolean; className?: string }) {
  return (
    <svg viewBox={apart ? "2 2 40 28" : "2 2 28 28"} fill="currentColor" aria-hidden className={cn("text-primary h-7 shrink-0", className)}>
      <path d="M9 3h2.5v10L20 9.500v13L11.500 19v10H9a6 6 0 0 1-6-6V9a6 6 0 0 1 6-6Z" />
      <g transform={apart ? "translate(12 0)" : undefined}>
        <path className={cn("opacity-60", !apart && "join")} d="M13.500 3H23a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6h-9.500v-7.020L22 25.480V6.520L13.500 10.020Z" />
      </g>
    </svg>
  );
}

export const Logo = ({ className }: { className?: string }) => (
  <span className={cn("inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight whitespace-nowrap", className)}>
    <Mark /> {SITE_NAME}
  </span>
);

/** The first letter of a name, for a person or an organization. */
export function Initial({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={cn("bg-secondary text-secondary-foreground grid size-8 shrink-0 place-items-center rounded-lg text-sm font-semibold", className)}>
      {[...name.trim()][0]?.toUpperCase()}
    </span>
  );
}
