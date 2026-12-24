import type { Feature, Permission } from "@cop/contracts";
import { Activity, ArrowLeftRight, BookOpen, Building2, CalendarDays, Coins, Contact, FolderClosed, ChartPie, CircleCheckBig, FileText, HandCoins, KeyRound, Layers, LayoutDashboard, Megaphone, PiggyBank, ReceiptText, RotateCcwKey, ScrollText, Settings, ShieldCheck, Shirt, Sprout, UserRound, UserStar, UsersRound, Wallet, type LucideIcon } from "lucide-react";

export type OrgPage = { path: string; label: string; about: string; needs: Permission | null; icon: LucideIcon; /** What one item is called on its own page. */ item?: string;
  /** Hidden when the organization has this turned off. */
  feature?: Feature;
  /** Only for people whose permission covers the whole organization, not just their own records. */
  whole?: true;
  /** Other words where there is also a member register. */
  register?: Words;
  /** Other words for someone who sees only their own records. */
  own?: Words;
};
type Words = { label: string; about: string };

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
    group: "Club",
    pages: [
      { path: "/events", label: "Events", about: "Practices, matches, meetings and other dates.", needs: "event.read", icon: CalendarDays, item: "Event", feature: "events" },
      { path: "/teams", label: "Teams", about: "Who plays where, and how the season goes.", needs: "team.read", icon: Shirt, item: "Team", feature: "teams" },
      { path: "/committee", label: "Committee", about: "Who holds which post, now and before.", needs: "committee.read", icon: UserStar, feature: "committee" },
    ],
  },
  {
    group: "Money",
    pages: [
      { path: "/fees", label: "Fees", about: "What members owe, and what they paid.", needs: "club_money.read", icon: ReceiptText, feature: "people", own: { label: "My fees", about: "What you owe, and what you paid." } },
      { path: "/club-money", label: "Club money", about: "Everything that came in and went out.", needs: "club_money.read", icon: Coins, feature: "people", whole: true },
      { path: "/funds", label: "Funds", about: "Money that several people pool together.", needs: "fund.read", icon: PiggyBank, item: "Fund", feature: "investing" },
      { path: "/investments", label: "Investments", about: "What the money is invested in, and what it is worth.", needs: "investment.read", icon: Sprout, feature: "investing" },
      { path: "/payments", label: "Payments", about: "Money received from shareholders and paid out to them.", needs: "contribution.read", icon: Wallet, feature: "investing" },
      { path: "/distributions", label: "Profit sharing", about: "Realized profit, divided between the holders.", needs: "distribution.read", icon: HandCoins, feature: "investing" },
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
      { path: "/people", label: "Member register", about: "Everyone who belongs here, with or without an account.", needs: "person.read", icon: Contact, item: "Person", feature: "people", own: { label: "My record", about: "What is on record about you." } },
      { path: "/members", label: "Members", about: "People who can sign in here, and people who applied.", needs: "member.read", icon: UsersRound, item: "Member", register: { label: "Sign-in access", about: "People with an account who can sign in here, and people who applied." } },
      { path: "/shareholders", label: "Shareholders", about: "People who can hold units or shares.", needs: "shareholder.read", icon: UserRound, item: "Shareholder", feature: "investing" },
      { path: "/ownership", label: "Ownership", about: "Shares in the organization itself.", needs: "ownership.read", icon: ChartPie, feature: "investing" },
      { path: "/roles", label: "Roles", about: "What each role allows.", needs: "role.read", icon: KeyRound },
    ],
  },
  {
    group: "Organization",
    pages: [
      { path: "/documents", label: "Documents", about: "Private files, with a second person checking each one.", needs: null, icon: FolderClosed },
      { path: "/audit", label: "Audit log", about: "Who did what, and when.", needs: "audit_log.read", icon: ScrollText },
      { path: "/settings", label: "Settings", about: "Details, rules, announcements, email and SMS, and API and AI access.", needs: null, icon: Settings },
    ],
  },
];

type Access = { features: readonly Feature[]; can: (permission: Permission) => boolean; canAll: (permission: Permission) => boolean };
/** Only decides what to show. The API checks every request itself. */
export const isAllowed = ({ needs, whole }: OrgPage, { can, canAll }: Access) => needs === null || (whole ? canAll(needs) : can(needs));
/** Every page, with the words that fit this organization and this person. */
export const orgPages = ({ features, canAll }: Access) =>
  ORG_PAGES.map((g) => ({ ...g, pages: g.pages.map((p) => ({ ...p, ...(features.includes("people") ? p.register : {}), ...(p.needs && !canAll(p.needs) ? p.own : {}) })) }));
/** The pages in the sidebar and the quick search. */
export const shownPages = (access: Access) =>
  orgPages(access).map((g) => ({ ...g, pages: g.pages.filter((p) => isAllowed(p, access) && (!p.feature || access.features.includes(p.feature))) })).filter((g) => g.pages.length > 0);

/** The pages of the super admin panel, under /platform. */
export const PLATFORM_PAGES: { group: string | null; pages: OrgPage[] }[] = [
  {
    group: "Platform",
    pages: [
      { path: "", label: "Health", about: "How the whole site is doing.", needs: null, icon: Activity },
      { path: "/organizations", label: "Organizations", about: "Every group on this site, its plan and what it uses.", needs: null, icon: Building2 },
      { path: "/users", label: "Users", about: "Everyone with an account.", needs: null, icon: UsersRound },
      { path: "/plans", label: "Plans", about: "How much an organization may use. Everything is free.", needs: null, icon: Layers },
      { path: "/announcements", label: "Announcements", about: "A message at the top of every page.", needs: null, icon: Megaphone },
    ],
  },
  {
    group: "Control",
    pages: [
      { path: "/administrators", label: "Administrators", about: "People who can open this panel.", needs: null, icon: ShieldCheck },
      { path: "/resets", label: "2FA resets", about: "For people who lost their phone and all their codes.", needs: null, icon: RotateCcwKey },
      { path: "/audit", label: "Audit log", about: "What administrators did, and what happened to accounts.", needs: null, icon: ScrollText },
    ],
  },
];

/** The page an address belongs to. `rest` is what follows /organizations/<orgId>, or /platform. */
export const findPage = (rest: string, groups = ORG_PAGES) => {
  const section = `/${rest.split("/")[1] ?? ""}`;
  return groups.flatMap((g) => g.pages).find((p) => p.path === (section === "/" ? "" : section));
};
