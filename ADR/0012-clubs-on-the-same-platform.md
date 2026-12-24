# ADR-0012: Clubs and associations on the same platform

Status: accepted, 2026-12-24

**Context:** The owner wants sports clubs, social clubs and associations to use Joint Venture too. They need a member register, fees, events, teams and a committee. They also need what investment groups already have: books that balance, approvals and private documents.

**Decision**
1. **One platform.** An organization has a `kind` and a list of `features`. A feature shows or hides pages. It is never a permission check. Organizations that already existed stay investment groups.
2. **A person in the register is not an account.** Children and players need none. A person can be linked to one membership, and that member then sees their own record, fees and events.
3. **Fees are on a cash basis.** A fee says who owes what. It reaches the ledger only when it is paid.
4. **Club money needs two people.** Fee payments, waivers, other income, spending and reversals are approval requests. Charging a fee is not, because it moves no money and can be waived.
5. **Every club money record has exactly one ledger entry.** Fees go to a control account that nobody can post to by hand, so the ledger and the fee list always agree. The daily check compares them.
6. **Nobody links or unlinks their own account.** Otherwise a person could unlink themselves, approve their own waiver, and link again.
7. **A register holds up to 1,000 people.** The free Cloudflare plan allows 5 million database reads a day for the whole platform. The limit can grow on the paid plan.
8. **A repeated event is a set of separate events.** Each is changed or cancelled on its own, so there is no series to keep in step.

**Alternatives**
- *A separate product for clubs:* two sets of accounting, approvals and sign-in to keep safe.
- *Every person needs an account:* impossible for children, and a barrier for everyone else.
- *Booking fees as income when they are charged:* shows income that may never arrive. A club that needs receivables in its books should ask its accountant first.

**Consequences**
- The register holds personal data about children. Birth dates, phone numbers, contacts and notes reach only people with `person.manage` and the linked person. API keys and AI tools can't use the club addresses.
- Someone else with `person.manage` could still unlink an approver first. That takes three people working together, and the audit log shows it.
- Two entries of the same part payment with different references can both be approved, because two real payments look the same. The person who records it and the one who approves it both get a warning.
- Spending is not limited by the recorded cash or bank balance.
- Not included: paying fees online, booking grounds, equipment stock.
