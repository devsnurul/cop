# UX concept

Joint Venture, v1.1. File references point at `apps/web`. Problems marked *fixed* are done in this version.

## Who uses it, and for what

| Person | Top tasks | Often on |
|---|---|---|
| Owner | See where things stand, bring people in, decide requests, set rules | Computer |
| Finance manager, accountant | Record payments, decide requests, match the bank, close periods, export reports | Computer |
| Shareholder | See what I own, what I still have to pay, and what I received | Phone |
| Super admin | Watch platform health, suspend an organization, handle 2FA resets | Computer |

## Main problems found

1. **No sense of place.** 16 equal links wrapped over three lines and every page had the organization's name as its title (`components/organization.tsx`). *Fixed: grouped sidebar, page titles, "where you are" line.*
2. **Everything looks equally important.** Overview shows 12 equal figures (`app/organizations/[orgId]/page.tsx`). Four matter daily.
3. **Actions are hidden in folded rows** that look like content (`Disclosure` in `components/app-ui.tsx`, used on nearly every page).
4. **Rules bury the work.** 23 approval rules sit under the list of requests, on the page people open to decide (`approvals/page.tsx`).
5. **A new owner doesn't know what to do next**, and empty lists don't say. *Fixed for the first steps: `components/setup-checklist.tsx`.*
6. **Lists carry no search, sorting or totals** (`members/page.tsx`, `payments/page.tsx`, `shareholders/page.tsx`).
7. **The front page showed service status**, not the product. *Fixed. The status moved to `/platform`.*

## Navigation

- **Computer:** sidebar with the organization switcher on top. **Phone:** the same list in a drawer.
- **Groups:** Overview and Approvals, then Money, Books, People, Organization. The list is in `lib/navigation.ts`, and the command palette reads the same list.
- **Top bar:** where you are, "Go to…" (Ctrl or Cmd + K), unread notifications, account menu with theme and sign out.
- A page that needs a permission the person lacks is left out. The API still checks every request.

## Visual direction

**Idea: the joint.** The logo is a dovetail, the woodworking joint in which two separate pieces hold each other as one. The same two pieces, and the bands of unequal width that flow into one block, make every illustration. An empty list shows the pieces apart.

The logo options are in [logo-options.png](logo-options.png). A was chosen: it says "separate parties, one thing" without letters, keeps its shape at 16 px and works in one colour. B blurs below 32 px and looks like a chart. C reads as initials only and says nothing about joining.

| Rule | Value |
|---|---|
| Typeface | Anek Bangla, in the app's own files. Drawn for Bangla and Latin together, with a real ৳. |
| Type scale | 13, 15 (body in the app), 17, 18, 20, 30, 36 px. The landing page goes to 84. Semibold for headings, never bold. |
| Numbers | `tabular-nums` always. Right-aligned in tables. |
| Spacing | Steps of 4. 24 between cards, 24 inside a card (16 on phones). |
| Colour | Pine green for the one main action and for "you are here". Grays lean slightly green. Red only for errors and what can't be undone, amber for waiting, green for approved. |
| Green parts | `.stage`: landing opening, closing, and sign-in side. Light or dark, like the rest of the page. |
| Depth | Fine borders, a lit top edge on cards. Shadows only for things that float. |
| Motion | 160 to 400 ms, once, to show where something came from. Off with "reduce motion". |
| Corners | 6 controls, 8 rows, 12 cards |

**States.** Loading: gray shapes of the coming content. Empty: the open joint, what is missing and how to add it. Error: what happened and "Try again". Saved: a green line where the form was.

## To do, page by page

| Page | Change |
|---|---|
| Overview | Four main figures large, the rest under "More figures". Pending approvals as a card at the top. A shareholder sees "You own", "Still to pay", "Received". Charts say so when there is no data. |
| Approvals | Tabs: Requests, Rules, Delegation. A request shows amount, who asked and progress in its row. Rules in one table. |
| Funds | Cards with value and cash. "Create a fund" as a main button. |
| Fund | Fund name as the page title. Actions as buttons that open a panel. Tabs: Holders, Investments, Actions. |
| Investments | Table with cost, value now and change. Mark valuations that are too old. |
| Payments | "Still to pay" first. Filter by person and status. Totals. |
| Profit sharing | Show the steps: calculated, approved, paid. Preview each person's part before asking. |
| Reports | Remember the dates. Keep the date bar visible while scrolling. |
| Accounting | Tabs: Journal, Accounts, Periods. Debit and credit totals stay visible while typing. |
| Bank matching | Two columns side by side. Unmatched lines first. |
| Members | Search. Table on computers. Invitations. Row menu for role and status. |
| Member, Shareholder | The person's name as the page title. |
| Shareholders | Search. Show units and what is outstanding. |
| Ownership | A chart of the parts beside the table. |
| Roles | List on the left, permissions grouped by subject on the right. |
| Documents | Filter by kind. Show "not checked" and "not scanned" clearly. |
| Audit log | Dates and person filters. Plain sentences instead of field names. |
| Settings | Timezone as a list, as in "Create an organization". Announcements on their own page. |
| My account | Google, password and 2FA as three rows with their state. |
| Notifications | Group by day. Open marks as read. |
| Platform | Its own sidebar group: Health, Organizations, Resets. |
