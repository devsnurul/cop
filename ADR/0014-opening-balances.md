# 0014: Opening balances from old books

Status: accepted, 2026-12-24

## Context

A group that already has books wants to start here with the right balances. Some accounts can't be posted by hand, because other records must agree with them. Shareholder capital goes with units, and investments at cost go with an investment.

## Decision

- A file holds the balances on one day. The lines of one fund are one request, and those without a fund are the organization's own.
- After a second person approves, one entry of the kind `opening_balance` is posted. In the same batch the holders get their units.
- Capital names its shareholder, and cost names its investment. Past profit goes to retained earnings, so it is never mixed with capital.
- Units: one for each 100 BDT of capital, as in a new fund. The file can give other numbers when people own different parts than their capital says. A fund with fixed shares must give them.
- It works once, and only in a fund with no standing entries and no holders. This is checked when asked and again inside the approval batch.
- It can be reversed until something else happens in the fund. The units go back too. After that, prices were worked out from these balances, so they stay.
- Paper gains are not brought in. The person records a valuation of the investment afterwards, which already does this correctly.
- These accounts are refused, with advice on what to do instead: 1590, 2100, 2200, 3200, 3300 and 4200.
- The cash flow statement counts this money as there at the start, not as money that came in.

## Consequences

- The approver may be one of the holders. In a small group everyone holds units, so nobody could approve otherwise. The person who asks still can't approve.
- Money still owed to shareholders from old books goes to accounts payable. A fund's free cash does not set it aside, so it is better to pay it before the change.
- An investment that was last valued more than the allowed number of days ago needs a valuation before units change.
- An accountant should check the balances before they are approved.
