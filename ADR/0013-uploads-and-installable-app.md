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

## Consequences

- Sending 100 lines takes about a minute, and the page must stay open. If it is closed, the same file can be uploaded again.
- The same words are not sent to a person again within an hour while the first notice is unread.
- Nothing can be read or entered without a connection.
