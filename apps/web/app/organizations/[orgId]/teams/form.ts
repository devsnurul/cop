import type { Team } from "@cop/contracts";
import { z } from "zod";

export const teamForm = z.object({ name: z.string().trim().min(2, "Enter at least 2 characters."), sport: z.string(), season: z.string(), active: z.enum(["yes", "no"]) });
export const toTeam = ({ active, ...values }: z.output<typeof teamForm>) => ({ ...values, active: active === "yes" });
export const teamFields = (team?: Team) => [
  { name: "name" as const, label: "Name", value: team?.name ?? "", hint: "Such as Under 16 or First eleven." },
  { name: "sport" as const, label: "Sport", value: team?.sport ?? "" },
  { name: "season" as const, label: "Season", value: team?.season ?? "", hint: "Such as 2026 or 2026/27." },
  { name: "active" as const, label: "Is it playing now?", value: team?.active === false ? "no" : "yes", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No, keep it for the record" }] },
];
