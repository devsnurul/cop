# Software Requirements Specification

Status: proposed (Phase 1).

## 1. Purpose and scope

Joint Venture lets independent organizations manage members, shareholders, pooled and individual investments, accounting and profit distribution. Sports clubs, social clubs and associations use it for their member register, fees, money, events, teams and committee. Each organization's data is private to it. A web application and a phone app for Android and iPhone use the same API.

**Out of scope:** acting as a bank, wallet or custodian; executing trades; giving investment advice; filing taxes.

## 2. Users

| User | Main needs |
|---|---|
| Platform administrator | Manage organizations and platform health, without routine access to their financial data |
| Organization owner, administrator | Set up the organization, members, roles and policies |
| Finance manager | Approve and oversee money movement, distributions and period closing |
| Accountant | Post entries, verify payments, reconcile, produce statements |
| Investment manager | Create and value investments, track performance |
| Compliance officer | Review applications, identity documents and agreements |
| Auditor | Read everything in the organization, change nothing |
| Shareholder | See their own holdings, contributions, profit and statements |
| Club treasurer | Charge fees, record payments, income and spending |
| Club secretary | Keep the member register, events and committee |
| Coach | Plan practices and matches, choose the squad, record who came |
| Club member | See their own record and fees, and reply to events |

## 3. Functional requirements

| ID | Requirement | Phase |
|---|---|---|
| AUTH-1 | Register, verify email, sign in and out, reset and change password | 3 |
| AUTH-2 | Sign in with Google; other OIDC providers through configuration | 3 |
| AUTH-3 | Link an external identity only after the user proves ownership of the existing account | 3 |
| AUTH-4 | TOTP 2FA with QR and manual entry, plus single-use hashed recovery codes | 3 |
| AUTH-5 | 2FA is optional, and required for everyone in an organization that chooses it | 3 |
| AUTH-6 | A fresh check (2FA, password or Google) before sensitive actions | 3 |
| AUTH-8 | Protected email change, and a manual recovery process for users who lose all 2FA methods | 3 |
| AUTH-7 | List and revoke active sessions | 3 |
| ACL-1 | System and custom roles with explicit deny and temporary grants | 3 |
| ACL-2 | Conditions on organization, resource, amount, status, department and time | 3 |
| ACL-3 | Field-level visibility | 4 |
| ORG-1 | One user can belong to several organizations with different roles | 4 |
| MEM-1 | Membership application with approve, reject and request-information outcomes | 4 |
| SHR-1 | Shareholder registration, agreement, ownership issue and capital contribution are four separate steps | 4, 5 |
| DOC-1 | Private, versioned documents with access checks and logs | 4 |
| APR-1 | Single, multi-level and parallel approvals with amount thresholds, deadlines and delegation | 4 |
| OWN-1 | Share classes, issues, transfers, snapshots, dilution | 5 |
| POOL-1 | Pooled funds and individual investment participation, fixed or dynamic | 5 |
| CAP-1 | Commitments, capital calls, contributions, withdrawals, capital returns | 5 |
| ACC-1 | Chart of accounts, journal, ledger, periods, reconciliation | 5 |
| PAY-1 | Manual payments with evidence and verification | 5 |
| PAY-2 | Online payments through provider adapters with verified webhooks. **Not in v1.0.0:** it needs a merchant account to build and test against. | After v1 |
| DST-1 | Calculated distributions that require approval before payment | 6 |
| RPT-1 | Balance sheet, income statement, cash flow, trial balance, ledger, shareholder statements | 6 |
| ANA-1 | Organization, investment and shareholder dashboards | 6 |
| ANA-2 | Forecasting and risk concentration | 6 |
| NTF-1 | In-app and email notifications with preferences | 7 |
| NTF-2 | An organization connects its own email and SMS service, chooses which notices it sends, sets a daily limit, and sees the last messages. It pays that company itself. | 9 |
| NTF-3 | An organization can also send announcements and event changes to people in its member register who have no account. Off until turned on, and each person can be left out. | 9 |
| RPT-2 | Exports with permission checks: CSV that opens in Excel, and PDF through the browser's "Save as PDF". There are no .xlsx downloads. | 7 |
| PLT-1 | Platform administration, health, usage, feature flags | 7 |
| CLB-1 | An organization chooses what it is, and which features its pages show | 8 |
| CLB-2 | Member register of up to 1,000 people without accounts, with import from an Excel or CSV file. Private details only for those who keep the register and the linked person. | 8 |
| CLB-3 | Fees once, monthly, quarterly or yearly. Charging twice skips who was charged. Part payments, waivers, and what is overdue. | 8 |
| CLB-4 | Other income and spending, in the same double-entry books. Mistakes are reversed. | 8 |
| CLB-5 | A second person approves every fee payment, waiver, income, expense and reversal. Nobody approves their own. | 8 |
| CLB-6 | Events with replies and attendance, weekly repeats, teams with a squad, match results | 8 |
| CLB-7 | Committee posts, with past terms kept | 8 |
| UPL-1 | Upload of .xlsx or .csv files for members, bank lines, fee payments, club income and spending, and shareholder contributions. Columns are found by their heading. The person sees every line before anything is sent. | 9 |
| UPL-2 | Each uploaded money line is a request of its own, with the same checks as one typed by hand, and a second person approves it. A payment reference that already waits or is recorded is refused, so the same file twice adds nothing twice. | 9 |
| UPL-3 | Upload of shareholders and accounting entries, up to 100 of each in a file. Someone who is already in the register is skipped. An entry with the same date, description and total as one that waits or is posted is refused, unless that one was reversed. An ID number that Excel shortened is refused. | 9 |
| UPL-4 | Opening balances from old books, by file. One request for each fund, and one for the organization itself. It posts one balanced entry and gives the holders their units. It works once, and only while the fund is empty. It can be reversed, with its units, until something else happens in the fund. | 9 |
| MOB-1 | A phone app for Android and iPhone: what a person owns or owes, approvals, money, fees, events, people and notices. It has no rules of its own: the API checks every action. | 9 |
| MOB-2 | Sign-in happens in the phone's browser and needs a press of a button. A recent check stays a rule of the server. | 9 |
| APP-1 | The website can be installed as an app (PWA). Without a connection it shows an offline page. It never keeps records of a group on the device. | 9 |

Audit events are not a separate phase. Every feature writes them from Phase 3 onward.

## 4. Financial rules

These must always hold. Each gets an automated test.

| ID | Rule |
|---|---|
| FIN-1 | Every posted entry balances, in total and within each pool |
| FIN-2 | Posted entries cannot be changed or deleted. Corrections are a reversal plus a new entry. |
| FIN-3 | Nothing posts into a closed period |
| FIN-4 | Amounts are integers in poisha. No floating-point arithmetic. |
| FIN-5 | A payment, webhook or command that arrives twice has one financial effect |
| FIN-6 | Ownership is a history of movements. Current holdings are always calculated from it. |
| FIN-7 | Return of capital is never recorded as profit |
| FIN-8 | Unrealized gains are never distributable |
| FIN-9 | Distribution lines add up exactly to the approved amount |
| FIN-10 | An approval covers the exact content approved. Any change requires new approval. |
| FIN-11 | The creator of a request can never approve it. No setting changes this, and it applies to one-person organizations too. |
| FIN-12 | No shareholder can change their own ownership records, whatever their role |
| FIN-13 | Shareholders may contribute different amounts, and may pay a commitment in part or in several payments. Only verified money counts as contributed. The unpaid part is shown as outstanding. |
| FIN-14 | Nobody can hold fewer than zero units or shares |
| FIN-15 | Ownership cannot be dated into a closed period, or on or before the record date of an approved distribution |
| FIN-16 | The same profit is distributed once. A distribution never exceeds distributable profit **at the moment of final approval**, and only one per pool or share class can be awaiting approval. |
| FIN-17 | Holdings cannot change while a distribution is awaiting approval, and its record date cannot be earlier than the latest change in holdings |
| FIN-18 | A reversal cancels its original exactly |

## 5. Calculation model

### Units and ownership

Shareholders hold **units** in a pool. A pool is either a fund that makes many investments, or a direct pool for one investment. Share of a pool = units held ÷ total units. Organization shares are recorded separately and have no effect on pool units.

- **Fixed ownership:** units are issued once, as agreed. Later contributions do not change them unless a new ownership change is approved.
- **Dynamic ownership:** each contribution issues units and each withdrawal redeems them.

### Unequal and partial contributions (confirmed 2026-12-23)

There is no required equal deposit. In a dynamic pool, units are issued only for money received and verified: someone who commits 50,000 BDT and pays 20,000 gets units for 20,000, and 30,000 stays outstanding.

In a fixed pool, the agreed share does not change when a payment is late or partial. Confirmed 2026-12-23 (Q7).

### Price of new units (confirmed 2026-12-23, Q1)

In dynamic pools, units are issued at the pool's current value per unit, not at the original price.

**Current value per unit** = the pool's net assets in the ledger ÷ total units. Net assets include approved valuations and exclude profit already declared for distribution.

- Every investment in the pool must have a valuation no older than the organization's limit (90 days by default, Q9). Otherwise no units are issued or redeemed until it is revalued.
- The figures used are saved with the unit issue. A guard checks that net assets have not changed since the calculation, so a valuation approved at the same moment causes a recalculation.
- Money that arrives while units cannot be issued is recorded as a liability to the shareholder. Units are issued later, at the value on that later date.

Example: a fund has 1,000 units bought at 100 BDT. Its value grows to 120,000 BDT, so each unit is worth 120. A new shareholder contributes 60,000.

| Method | New shareholder's share | Value of that share after joining |
|---|---|---|
| Current value (chosen) | 500 of 1,500 units = 33.33% | 60,000 |
| Capital contributed | 60,000 of 160,000 = 37.5% | 67,500 |

With the second method, 7,500 BDT of gain earned by existing shareholders moves to the new one on the day they join.

### Withdrawals (confirmed 2026-12-23, Q8)

A withdrawal pays realized value only. Paper gains stay in the pool, which keeps FIN-8 true. Paper losses do reduce the payment, so a leaver cannot pass them to the others.

`payment per unit = (net assets − unrealized gains) ÷ total units`

The payment is then split:

- **Capital:** what the shareholder paid for the units being redeemed, at average cost.
- **Gain:** anything above that comes from retained earnings and is reported as profit.
- **Shortfall:** anything below that goes to a separate withdrawal adjustment account in equity.

Example: Rahim paid 50,000 BDT for 500 of 1,000 units. The fund is now worth 120,000.

| If the 20,000 gain is | Rahim receives | Capital | Gain |
|---|---|---|---|
| Realized | 60,000 | 50,000 | 10,000 |
| Only on paper | 50,000 | 50,000 | 0 |

One effect to know about: someone who buys in at a value that includes paper gains, then leaves before those gains are realized, gets back less than they paid. The screen must say so before they join and before they withdraw.

### Profit

| Term | Definition |
|---|---|
| Gross profit | Realized income − direct investment costs |
| Net profit | Gross profit − investment and operating expenses |
| Unrealized gain or loss | Approved valuation − carrying cost. Shown separately and never merged into realized profit. |
| Distributable profit | Realized net profit to date − earlier distributions − gains paid in withdrawals. To keep a reserve, declare less than this. Losses carried forward reduce it. Never below zero. |
| ROI | (Realized profit + unrealized gain) ÷ capital invested, always shown with both parts separate |

### Splitting an amount

1. Each shareholder gets `floor(amount × units ÷ total units)`, calculated with `BigInt`.
2. Leftover poisha go one each to the largest remainders.
3. Ties are broken by shareholder ID, so the result is always the same.

Example: 100,000.00 BDT across three equal shareholders is 33,333.34, 33,333.33 and 33,333.33. The total is exact.

Withholding is calculated per line, rounded half up to the poisha, and posted to a liability account. Rates are configured by the organization. The system ships with none.

### Typical entries

| Event | Debit | Credit |
|---|---|---|
| Contribution verified | Bank | Shareholder capital |
| Money received before units can be issued | Bank | Contributions awaiting units (liability) |
| Those units issued | Contributions awaiting units | Shareholder capital |
| Investment made | Investment | Bank |
| Investment income received | Bank | Investment income |
| Expense paid | Expense | Bank |
| Investment sold above cost | Bank | Investment (cost), Realized gain |
| Valuation increase approved | Investment valuation adjustment | Unrealized gain reserve |
| Distribution approved | Retained earnings | Distributions payable, Withholding payable |
| Distribution paid | Distributions payable | Bank |
| Withdrawal with a gain | Shareholder capital, Retained earnings (gain) | Bank |
| Withdrawal with a shortfall | Shareholder capital | Bank, Withdrawal adjustment |
| Capital returned to all holders | Shareholder capital | Bank |

When an investment is sold, its unrealized gain entry is reversed at the same time, so the gain is not counted twice.

### Distribution steps

1. **Draft:** the server calculates the limit and every line. Nothing is locked.
2. **Submit:** the lines are recalculated. The submission is refused if holdings changed after the record date, or if another distribution is already pending. Holdings are then frozen.
3. **Final approval:** the limit is recalculated inside the same batch. If profit has fallen below the declared amount, approval fails.
4. **After approval, rejection or cancellation:** holdings can change again, dated after the record date.

An approved distribution may have a later payment date.

## 6. Non-functional requirements

| Area | Requirement |
|---|---|
| Tenant isolation | Tested for every endpoint, not by sample |
| Security | See [SECURITY.md](SECURITY.md). Independent penetration test before real money is used. |
| Performance | Target: 95% of ordinary API reads under 500 ms at the server. To be measured on staging. |
| Accessibility | WCAG 2.1 AA |
| Recovery | Restore to any minute in the last 30 days, plus weekly exports. Tested before launch. |
| Language | English first, with text kept separate so Bangla can be added |

## 7. Open questions

Q1, Q2 and Q7 to Q10 are answered. The others have a working default.

| ID | Question | Proposed answer |
|---|---|---|
| Q1 | When someone joins a dynamic pool after it has gained or lost value, at what price do they buy in? | **Answered 2026-12-23: current value per unit.** |
| Q2 | May a one-person organization approve its own transactions? | **Answered 2026-12-23: no.** Such an organization needs a second authorized person before it can approve anything. |
| Q3 | Is member capital equity, or a liability if members can demand it back? | Equity, with configurable accounts. **An accountant should confirm.** |
| Q4 | Which payment provider comes first? | Manual payments first. Then the first provider you hold a merchant account with. |
| Q5 | Does collecting and investing members' money require a licence or registration in Bangladesh? | **A lawyer must confirm before launch.** The software cannot settle this. |
| Q6 | How long must identity and financial documents be kept? | Keep everything until legal advice sets a period |
| Q7 | In a fixed pool, does a shareholder who has paid only part still receive their full agreed share of profit? | **Answered 2026-12-23: yes,** with the unpaid amount shown as outstanding |
| Q8 | When a member withdraws, are they paid their share of gains that exist only on paper? | **Answered 2026-12-23: no, realized value only.** An accountant should still confirm the entries. |
| Q9 | How old may a valuation be when units are bought or redeemed? | **Answered 2026-12-23: 90 days,** adjustable by the organization |
| Q10 | Can two pools share one investment? | **Answered 2026-12-23: no.** One investment belongs to one pool. |
