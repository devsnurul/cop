import type { Commitment, ShareholderStatement } from "@cop/contracts";
import { add } from "./money";

/** What is still open for one person, the earliest first. */
export const openCommitments = (all: Commitment[], shareholderId?: string) =>
  all.filter((c) => (shareholderId === undefined || c.shareholderId === shareholderId) && !c.cancelled && c.outstanding !== "0").sort((a, b) => a.dueDate.localeCompare(b.dueDate));

/** The same numbers as on the statement of the website. */
export function summarize(s: ShareholderStatement) {
  const sum = (key: "value" | "withdrawable" | "capital" | "outstanding") => add(s.funds.map((f) => f[key]));
  const out = s.movements.filter((m) => m.kind !== "contribution" && m.kind !== "opening");
  const total = (paid: boolean, profit: boolean) => add(out.filter((m) => m.paid === paid && (m.kind === "distribution") === profit).map((m) => m.amount));
  const [value, capital] = [sum("value"), sum("capital")];
  return {
    value, capital, gain: value - capital, withdrawable: sum("withdrawable"), outstanding: sum("outstanding"),
    /** Agreed, but not paid to them yet. */
    owedToThem: total(false, true) + total(false, false),
    profitPaid: total(true, true), returned: total(true, false),
    empty: s.shares.length === 0 && s.funds.length === 0 && s.movements.length === 0,
  };
}
