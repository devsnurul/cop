/** The date and time on the clock there, as YYYY-MM-DDTHH:MM. */
export const localIn = (iso: string | number, timezone: string) => new Date(iso).toLocaleString("sv-SE", { timeZone: timezone, dateStyle: "short", timeStyle: "short" }).replace(" ", "T");
/** The other way: what the clock shows there, as UTC. */
export function toUtc(local: string, timezone: string) {
  const wall = Date.parse(`${local}Z`);
  const ahead = (at: number) => Date.parse(`${localIn(at, timezone)}Z`) - at;
  // The second look is for days when the clocks change.
  return new Date(wall - ahead(wall - ahead(wall))).toISOString();
}
