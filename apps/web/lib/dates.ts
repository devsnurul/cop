import { localIn } from "@cop/contracts";

/** Today in the organization's time zone, as YYYY-MM-DD. */
export const todayIn = (timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
/** A calendar date has no time zone, so it is written as it is. */
export const formatDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });
/** The date there, as YYYY-MM-DD. */
export const dayIn = (iso: string, timezone: string) => localIn(iso, timezone).slice(0, 10);
export const formatClock = (iso: string, timezone: string) => new Date(iso).toLocaleTimeString(undefined, { timeZone: timezone, timeStyle: "short" });
/** Such as "Thursday, 24 December". */
export const formatWeekday = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
