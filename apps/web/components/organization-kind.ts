import type { Feature, OrganizationKind } from "@cop/contracts";

export const KINDS: { value: OrganizationKind; label: string; about: string }[] = [
  { value: "investment", label: "Investment group", about: "Pool money, invest it, and share the profit." },
  { value: "sports_club", label: "Sports club", about: "Members, fees, teams, matches and attendance." },
  { value: "club", label: "Social or cultural club", about: "Members, fees, events and a committee." },
  { value: "association", label: "Association or society", about: "A member register, yearly fees, meetings and a committee." },
  { value: "other", label: "Something else", about: "Start with members, fees and events, and add the rest later." },
];

export const FEATURE_INFO: Record<Feature, { label: string; about: string }> = {
  investing: { label: "Investing", about: "Funds, investments, payments, profit sharing, shareholders and ownership." },
  people: { label: "Members and fees", about: "Member register, fees and club money." },
  events: { label: "Events", about: "Calendar, replies and attendance." },
  teams: { label: "Teams", about: "Squads, fixtures and results." },
  committee: { label: "Committee", about: "Who holds which post, now and before." },
};
