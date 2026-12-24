import type { ReactNode } from "react";
import { PlatformLayout } from "@/components/platform";
import { privatePage } from "@/lib/site";
import { Providers } from "../providers";

export const metadata = privatePage("Platform");

export default function Layout({ children }: { children: ReactNode }) {
  return <Providers><PlatformLayout>{children}</PlatformLayout></Providers>;
}
