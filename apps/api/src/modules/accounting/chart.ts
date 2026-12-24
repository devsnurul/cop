import type { Account } from "@cop/contracts";

/** What each business event posts to. `control` accounts must match other records, so nobody posts to them by hand. */
export type EventKey =
  | "cash" | "bank" | "investment_cost" | "valuation_adjustment" | "awaiting_units" | "distributions_payable" | "withholding_payable"
  | "shareholder_capital" | "retained_earnings" | "unrealized_reserve" | "withdrawal_adjustment" | "investment_income" | "realized_gain"
  | "realized_loss" | "investment_expense" | "operating_expense" | "membership_fees";
export const CONTROL_KEYS: readonly EventKey[] = [
  "investment_cost", "valuation_adjustment", "awaiting_units", "distributions_payable", "shareholder_capital",
  "unrealized_reserve", "withdrawal_adjustment", "membership_fees",
];

export const DEFAULT_CHART: { code: string; name: string; type: Account["type"]; event?: EventKey }[] = [
  { code: "1000", name: "Cash", type: "asset", event: "cash" },
  { code: "1010", name: "Bank", type: "asset", event: "bank" },
  { code: "1200", name: "Accounts receivable", type: "asset" },
  { code: "1500", name: "Investments at cost", type: "asset", event: "investment_cost" },
  { code: "1590", name: "Investment valuation adjustment", type: "asset", event: "valuation_adjustment" },
  { code: "2000", name: "Accounts payable", type: "liability" },
  { code: "2100", name: "Contributions awaiting units", type: "liability", event: "awaiting_units" },
  { code: "2200", name: "Payable to shareholders", type: "liability", event: "distributions_payable" },
  { code: "2210", name: "Withholding payable", type: "liability", event: "withholding_payable" },
  { code: "3000", name: "Shareholder capital", type: "equity", event: "shareholder_capital" },
  { code: "3100", name: "Retained earnings", type: "equity", event: "retained_earnings" },
  { code: "3200", name: "Unrealized gain reserve", type: "equity", event: "unrealized_reserve" },
  { code: "3300", name: "Withdrawal adjustment", type: "equity", event: "withdrawal_adjustment" },
  { code: "4000", name: "Investment income", type: "income", event: "investment_income" },
  { code: "4100", name: "Realized gain", type: "income", event: "realized_gain" },
  { code: "4200", name: "Membership fees", type: "income", event: "membership_fees" },
  { code: "4300", name: "Donations and sponsors", type: "income" },
  { code: "4400", name: "Events and tickets", type: "income" },
  { code: "4900", name: "Other income", type: "income" },
  { code: "5000", name: "Investment costs", type: "expense", event: "investment_expense" },
  { code: "5100", name: "Operating expenses", type: "expense", event: "operating_expense" },
  { code: "5200", name: "Realized loss", type: "expense", event: "realized_loss" },
  { code: "5300", name: "Equipment", type: "expense" },
  { code: "5310", name: "Venue and rent", type: "expense" },
  { code: "5320", name: "Events and travel", type: "expense" },
];
