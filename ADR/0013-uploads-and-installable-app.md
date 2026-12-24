# ADR-0013: Files are read in the browser, and each money line is its own request

**Status:** accepted, 2026-12-24

## Context

Groups keep their records in Excel. Typing a hundred payments by hand is slow. The free plan allows about 10 ms of processing for a request, and a money record needs a second person.

## Decision

- **The browser reads the file.** It uses `read-excel-file` (fixed version, loaded only when someone chooses an .xlsx file), in the build without web workers, because the content policy blocks those. The file itself is never sent.
- **Columns are found by heading.** A heading that is not known is named on the screen. A cell outside the heading is an error.
- **Every line is checked before anything is sent.** One wrong line stops the whole file.
- **Each money line uses the same API address as the form**, one after another, up to 100 lines. No rule exists twice, and one refused line does not stop the others.
- **The API refuses a reference that already waits for approval** in the same method. This makes it safe to upload a corrected file again. The unique index stays the last check at approval.
- **An approver can tick several payments** and approve them together. Each is still decided and logged on its own. Only what is on the screen can be ticked.
- **The service worker keeps only the offline page and its styles.** Records are not stored on the device, because phones are shared and lost.

## Added in v1.4.0: shareholders and accounting entries

- **An entry has no reference**, so its date, description and total stand for it. The API refuses an equal one, also when it is typed by hand. A reversed entry does not count.
- **A shareholder is recognised by name in the browser.** The API does not refuse a name, because two people can share one. They are registered by hand.
- **Excel keeps 15 digits of a number**, so a 17-digit national ID in a number cell loses its end. Such a cell is refused, because these details can't be changed later.
- **An approver can tick these two kinds too**, on the same terms as payments.

## Consequences

- Sending 100 lines takes about a minute, and the page must stay open. If it is closed, the same file can be uploaded again.
- The same words are not sent to a person again within an hour while the first notice is unread.
- Nothing can be read or entered without a connection.
