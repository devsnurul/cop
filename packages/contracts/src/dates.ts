// Making a formatter is slow, and a year of weekly events needs hundreds of answers.
const clocks = new Map<string, Intl.DateTimeFormat>();
/** The date and time on the clock there, as YYYY-MM-DDTHH:MM. */
export function localIn(iso: string | number, timezone: string) {
  const clock = clocks.get(timezone) ?? new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "short" });
  clocks.set(timezone, clock);
  return clock.format(new Date(iso)).replace(" ", "T");
}
/** The other way: what the clock shows there, as UTC. */
export function toUtc(local: string, timezone: string) {
  const wall = Date.parse(`${local}Z`);
  const ahead = (at: number) => Date.parse(`${localIn(at, timezone)}Z`) - at;
  // The second look is for days when the clocks change.
  return new Date(wall - ahead(wall - ahead(wall))).toISOString();
}
