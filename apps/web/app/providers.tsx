"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import "@/lib/install";

// One for the whole visit, so moving between sections keeps what was loaded. The pages are built as files, so no two people share it.
// An answer counts as new for a moment, so parts of a page that appear one after another don't each ask again.
const client = new QueryClient({ defaultOptions: { queries: { staleTime: 10_000 } } });

export function Providers({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
