/** Today where the organization is, as YYYY-MM-DD. */
export const today = (timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
