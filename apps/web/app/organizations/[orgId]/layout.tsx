import type { ReactNode } from "react";
import { OrganizationLayout } from "@/components/organization-layout";

// One file serves every organization. See lib/path.ts.
export const generateStaticParams = () => [{ orgId: "_" }];

export default function Layout({ children }: { children: ReactNode }) {
  return <OrganizationLayout>{children}</OrganizationLayout>;
}
