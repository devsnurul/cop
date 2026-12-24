import type { ReactNode } from "react";

export const generateStaticParams = () => [{ teamId: "_" }];

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
