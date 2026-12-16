# 0019: nixie limits retries when an action has no recorded result

- Date: 2026-11-22
- Updated: 2026-12-08
- Decided by: the user
- Status: decided

## Decision

When an external action has no recorded result, nixie retries automatically only if the service
still deduplicates requests with the original idempotency key or a reliable check shows the action
didn't happen. If the check confirms the action happened, nixie closes the action as done. You can
request a retry if nixie asks you to settle the outcome and offers a retry.

If the wallet may have submitted a payment but can't confirm the payment during checkout, the wallet
records an unconfirmed purchase and closes the action without asking you. If nixie restarts with the
wallet enabled and the wallet logged that it may have submitted an interrupted payment, nixie closes
the payment. In that case, nixie also adds an unconfirmed purchase for the payment if none exists.
If the wallet didn't log that it may have submitted the payment, nixie marks the interrupted payment
as failed. The wallet refuses to retry an unresolved payment if it logged that it may have submitted
the payment.

See
[retry limits and settlement choices](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/core/actions.md#settling-an-unknown-outcome).

## Why

- An outside service can act before nixie records the result.
- nixie cannot undo some duplicate actions, such as sending a second email.

## Rejected alternatives

| Option                                                                | Why not                                                                             |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Retry every attempt with no recorded result                           | The service could carry out the same action twice.                                  |
| Drop every attempt with no recorded result                            | nixie could lose work without telling you if the service never received it.         |
| Mark every missing result as unknown and ask about unresolved actions | nixie can mark an unsent payment as failed or log a possible charge without asking. |
