"use client";

import type { ReactNode } from "react";
import { OrganizationFrame } from "@/components/organization";
import { SignedIn } from "@/components/signed-in";

export function OrganizationLayout({ children }: { children: ReactNode }) {
  return <SignedIn>{() => <OrganizationFrame>{children}</OrganizationFrame>}</SignedIn>;
}
