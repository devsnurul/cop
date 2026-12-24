# 0015: Email and SMS through each organization's own account

Status: accepted, 2026-12-24

## Context

Joint Venture is free, and the owner does not want to pay for other people's messages. Notices in the app cost nothing. Some organizations also want email or SMS, and are ready to pay for it.

## Decision

- An organization connects its own account at a company we support: Brevo, Resend or SendGrid for email, and Alpha SMS, BulkSMSBD or Twilio for SMS. It pays that company directly.
- Only these companies, at addresses fixed in the code. A free choice of address would let someone point our server at a private network.
- The key is encrypted with the existing versioned keys, tied to the organization and the channel. It can't be read again. A saved key is never used for another company or account.
- Notices go through the queue. A row is written before each message is sent, so a job that runs twice never sends or costs twice.
- When the company says it is busy (429 or 503), we try again after 5 and 30 minutes. After any other server error, or no answer, we don't, because the message may have been sent. A refusal is shown to the organization with the company's reason.
- A daily limit protects against an unexpected bill. Messages over it stay in the app only. It can be 500 at most, because all organizations share one free queue, and these messages wait behind everyone's other notices.
- Messages hold no amounts. An SMS is short, so that English text fits in one.
- People choose for themselves: they can turn emails off by kind, and get SMS only if they add a number.
- **People in the register without an account** (added 2026-12-25) can get announcements and event changes. They can't sign in, so the message holds the whole text, cut to one SMS in English or two in Bangla.
  - It is off until the organization turns it on, because these people never chose it here, and many are children.
  - They can't turn it off themselves either, so the club keeps "no messages" in their record. It is checked again when each message is sent.
  - A family that shares one number or address gets one message.

## Consequences

- Security emails about an account stay with the platform, because they don't belong to one organization.
- A phone number is not confirmed with a code. A wrong number would get the notices, which is why they hold no amounts.
- "Sent" means that the company accepted the message, not that it arrived.
- SSL Wireless and other companies that accept only a fixed sender address can't be used, because Workers have none.
