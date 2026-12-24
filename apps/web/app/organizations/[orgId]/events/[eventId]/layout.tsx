import type { ReactNode } from "react";

export const generateStaticParams = () => [{ eventId: "_" }];

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
