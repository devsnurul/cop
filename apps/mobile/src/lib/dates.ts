// Written out by hand, because each phone's own date styles differ and the rest of the app is in English.
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const two = (n: number) => String(n).padStart(2, "0");

const clocks = new Map<string, Intl.DateTimeFormat>();
/** The date and time on the clock there. */
export function clockIn(at: string | number, timeZone: string) {
  const clock = clocks.get(timeZone) ?? new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  clocks.set(timeZone, clock);
  const parts = Object.fromEntries(clock.formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${two(Number(parts.month))}-${two(Number(parts.day))}`, time: `${two(Number(parts.hour) % 24)}:${two(Number(parts.minute))}` };
}
export const todayIn = (timeZone: string) => clockIn(Date.now(), timeZone).day;
export const dayIn = (at: string, timeZone: string) => clockIn(at, timeZone).day;
/** "18:30" becomes "6:30 PM". */
export function hours(time: string) {
  const [h = 0, m = 0] = time.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${two(m)} ${h < 12 ? "AM" : "PM"}`;
}
export const formatClock = (at: string, timeZone: string) => hours(clockIn(at, timeZone).time);

const split = (day: string) => day.split("-").map(Number) as [number, number, number];
const weekday = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()] ?? "";
const month = (m: number) => MONTHS[m - 1] ?? "";
/** A calendar date, such as "24 Dec 2026". It has no time zone, so it is written as it is. */
export function formatDay(day: string) {
  const [y, m, d] = split(day);
  return `${d} ${month(m).slice(0, 3)} ${y}`;
}
/** "Thursday, 24 December" */
export function formatWeekday(day: string) {
  const [, m, d] = split(day);
  return `${weekday(day)}, ${d} ${month(m)}`;
}
export const monthTitle = (day: string) => `${month(split(day)[1])} ${split(day)[0]}`;
export const monthShort = (day: string) => month(split(day)[1]).slice(0, 3).toUpperCase();
export const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
export const addMonths = (day: string, months: number) => {
  const [y, m] = split(day);
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 10);
};

/** A moment on this phone's own clock. */
const here = (at: string) => {
  const d = new Date(at);
  return { day: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` };
};
/** "Today", "Yesterday", or the date. */
export function dayName(day: string, today: string) {
  if (day === today) return "Today";
  if (day === addDays(today, -1)) return "Yesterday";
  if (day === addDays(today, 1)) return "Tomorrow";
  return day.slice(0, 4) === today.slice(0, 4) ? formatWeekday(day) : formatDay(day);
}
export const hereDay = (at: string) => dayName(here(at).day, here(new Date().toISOString()).day);
export const hereTime = (at: string) => hours(here(at).time);
/** "Today, 6:30 PM" */
export const formatMoment = (at: string) => `${hereDay(at)}, ${hereTime(at)}`;
