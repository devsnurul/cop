import type { ReactNode } from "react";

export const generateStaticParams = () => [{ membershipId: "_" }];

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
