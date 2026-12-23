/** Today in the organization's time zone, as YYYY-MM-DD. */
export const todayIn = (timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
/** A calendar date has no time zone, so it is written as it is. */
export const formatDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });
