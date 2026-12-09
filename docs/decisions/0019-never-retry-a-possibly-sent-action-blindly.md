# 0019: nixie limits retries when an action has no recorded result

- Date: 2026-11-22
- Updated: 2026-12-08
- Decided by: Unrecorded
- Status: decided

## Decision

When nixie has no recorded result, it retries automatically only if the service still honors the
same idempotency key or a check returns no match for the action. If nixie asks you to settle the
outcome and offers a retry, you can request one.

The wallet refuses to retry an unresolved payment if nixie recorded that it may have submitted the
payment. If nixie restarts with the wallet enabled and has logged a possible submission but has no
purchase record, it marks the interrupted payment unconfirmed without asking you.

See
[retry limits and settlement choices](../architecture/core/actions.md#settling-an-unknown-outcome).

## Why

- An outside service can act before nixie records the result.
- nixie cannot undo some duplicate actions, such as sending a second email.

## Rejected alternatives

| Option                                               | Why not                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------- |
| Retry every attempt with no recorded result          | The service could carry out the same action twice.                         |
| Drop every attempt with no recorded result           | nixie could silently lose work the service never received.                 |
| Ask you to settle every outcome nixie cannot confirm | nixie can report an unconfirmed payment without keeping the purchase open. |
