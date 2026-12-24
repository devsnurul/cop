import type { Permission } from "@cop/contracts";
import { ArrowLeftRight, BookOpen, FolderClosed, ChartPie, CircleCheckBig, FileText, HandCoins, KeyRound, LayoutDashboard, PiggyBank, ScrollText, Settings, Sprout, UserRound, UsersRound, Wallet, type LucideIcon } from "lucide-react";

export type OrgPage = { path: string; label: string; about: string; needs: Permission | null; icon: LucideIcon; /** What one item is called on its own page. */ item?: string };

/** The pages of an organization, in the order of the sidebar. */
export const ORG_PAGES: { group: string | null; pages: OrgPage[] }[] = [
  {
    group: null,
    pages: [
      { path: "", label: "Overview", about: "Where things stand today.", needs: null, icon: LayoutDashboard },
      { path: "/approvals", label: "Approvals", about: "Requests that wait for a decision, and the rules for deciding.", needs: null, icon: CircleCheckBig },
    ],
  },
  {
    group: "Money",
    pages: [
      { path: "/funds", label: "Funds", about: "Money that several people pool together.", needs: "fund.read", icon: PiggyBank, item: "Fund" },
      { path: "/investments", label: "Investments", about: "What the money is invested in, and what it is worth.", needs: "investment.read", icon: Sprout },
      { path: "/payments", label: "Payments", about: "Money received from shareholders and paid out to them.", needs: "contribution.read", icon: Wallet },
      { path: "/distributions", label: "Profit sharing", about: "Realized profit, divided between the holders.", needs: "distribution.read", icon: HandCoins },
    ],
  },
  {
    group: "Books",
    pages: [
      { path: "/reports", label: "Reports", about: "Statements you can read, print or export.", needs: "report.read", icon: FileText },
      { path: "/accounting", label: "Accounting", about: "Accounts, journal entries and periods.", needs: "journal_entry.read", icon: BookOpen },
      { path: "/reconciliation", label: "Bank matching", about: "Compare the ledger with the bank statement.", needs: "payment.reconcile", icon: ArrowLeftRight },
    ],
  },
  {
    group: "People",
    pages: [
      { path: "/members", label: "Members", about: "People who can sign in here, and people who applied.", needs: "member.read", icon: UsersRound, item: "Member" },
      { path: "/shareholders", label: "Shareholders", about: "People who can hold units or shares.", needs: "shareholder.read", icon: UserRound, item: "Shareholder" },
      { path: "/ownership", label: "Ownership", about: "Shares in the organization itself.", needs: "ownership.read", icon: ChartPie },
      { path: "/roles", label: "Roles", about: "What each role allows.", needs: "role.read", icon: KeyRound },
    ],
  },
  {
    group: "Organization",
    pages: [
      { path: "/documents", label: "Documents", about: "Private files, with a second person checking each one.", needs: null, icon: FolderClosed },
      { path: "/audit", label: "Audit log", about: "Who did what, and when.", needs: "audit_log.read", icon: ScrollText },
      { path: "/settings", label: "Settings", about: "Name, timezone and announcements.", needs: null, icon: Settings },
    ],
  },
];

/** The page an address belongs to. `rest` is what follows /organizations/<orgId>. */
export const findPage = (rest: string) => {
  const section = `/${rest.split("/")[1] ?? ""}`;
  return ORG_PAGES.flatMap((g) => g.pages).find((p) => p.path === (section === "/" ? "" : section));
};
