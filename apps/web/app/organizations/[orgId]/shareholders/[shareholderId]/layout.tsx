import type { ReactNode } from "react";

export const generateStaticParams = () => [{ shareholderId: "_" }];

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
