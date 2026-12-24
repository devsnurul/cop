import dynamic from "next/dynamic";
import type { FC } from "react";
import { Skeleton } from "@/components/ui/skeleton";

/** A part of a page that loads on its own. If its file can't be had, only this part says so and the rest of the page stays. */
export const lazyPart = <P,>(load: () => Promise<{ default: FC<P> }>) =>
  dynamic(() => load().catch((): { default: FC<P> } => ({ default: () => <p role="alert" className="text-muted-foreground text-sm">This part did not load. Reload the page to try again.</p> })), {
    loading: () => <Skeleton role="status" aria-label="Loading" className="h-10 w-full" />,
  });
