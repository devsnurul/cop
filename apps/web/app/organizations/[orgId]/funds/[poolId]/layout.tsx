import type { ReactNode } from "react";

export const generateStaticParams = () => [{ poolId: "_" }];

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
