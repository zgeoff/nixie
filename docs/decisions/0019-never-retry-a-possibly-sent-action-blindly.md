# 0019: nixie limits retries when an action has no recorded result

- Date: 2026-11-22
- Updated: 2026-12-08
- Decided by: the user
- Status: decided

## Decision

When an external action has no recorded result, nixie retries automatically only if the service
still deduplicates requests with the original idempotency key or a reliable check shows the action
didn't happen. If the check confirms the action happened, nixie closes it as done. If nixie asks you
to settle the outcome, you can request a retry when nixie offers one.

When the wallet may have submitted a payment and can't confirm it during checkout, it records an
unconfirmed purchase and closes the action without asking you. When nixie restarts with the wallet
enabled, it closes an interrupted payment if the wallet logged a possible submission and adds an
unconfirmed purchase if none exists. If the wallet logged no possible submission, nixie marks the
interrupted payment as failed. The wallet refuses retries for unresolved payments with a recorded
possible submission.

See
[retry limits and settlement choices](../architecture/core/actions.md#settling-an-unknown-outcome).

## Why

- An outside service can act before nixie records the result.
- nixie cannot undo some duplicate actions, such as sending a second email.

## Rejected alternatives

| Option                                                                | Why not                                                                            |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Retry every attempt with no recorded result                           | The service could carry out the same action twice.                                 |
| Drop every attempt with no recorded result                            | nixie could silently lose work the service never received.                         |
| Mark every missing result as unknown and ask about unresolved actions | nixie can fail a payment it never sent or record a possible charge without asking. |
