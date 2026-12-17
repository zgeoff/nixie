# 0019: nixie limits retries when a send has no recorded outcome

- Date: 2026-11-22
- Updated: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

When a send's attempt started and has no recorded outcome, nixie asks the feature's probe whether
the attempt landed:

- `landed` records the send as done.
- `missing` means the service never got the attempt, so nixie attempts the send again with the same
  key.
- `unknown`, or no probe, raises a question with the choices retry, happened and drop.

nixie retries without a probe's `missing` only in two cases: the service deduplicates by the send's
key and the attempt is inside the service's window, or a repeat has no further effect, such as a
read. When you answer happened, nixie records the send as done with no reply, confirmed by you.
Before each attempt, nixie asks the policy again, and a deny abandons the send.

The wallet is not ported yet. When it is, it keeps its own rule for payments, which its send
declares. It never retries a payment it may have submitted. When it can't confirm such a payment, it
records an unconfirmed purchase and closes the send without asking you. When it didn't submit the
payment, it records the payment as failed.

## Why

- An outside service can act before nixie records the outcome.
- nixie can't undo some duplicate actions, such as a second email.

## Rejected alternatives

| Option                                       | Why not                                                                                |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| Retry every attempt with no recorded outcome | The service could carry out the same action twice.                                     |
| Drop every attempt with no recorded outcome  | nixie could lose work without telling you if the service never received it.            |
| Ask about every unknown outcome              | nixie can mark an unsent payment as failed or record a possible charge without asking. |
