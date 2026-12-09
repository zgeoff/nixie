# 0019: nixie limits retries when an action has no recorded result

- Date: 2026-11-22
- Updated: 2026-12-08
- Decided by: Unrecorded
- Status: decided

## Decision

When nixie has no recorded result for an attempt, it retries automatically only if the outside
service will ignore a duplicate or a check with the service shows the action did not happen. If
nixie cannot resolve the outcome of an action outside the wallet, you can decide whether to retry.

The wallet refuses to retry a payment that may have gone through. After a restart, nixie records
such a payment as unconfirmed without asking you to settle it.

## Why

- An outside service can act before nixie records the result.
- nixie cannot undo some duplicate actions, such as sending a second email.

## Rejected alternatives

| Option                                               | Why not                                                                    |
| ---------------------------------------------------- | -------------------------------------------------------------------------- |
| Retry every attempt with no recorded result          | The service could carry out the same action twice.                         |
| Drop every attempt with no recorded result           | nixie could silently lose work the service never received.                 |
| Ask you to settle every outcome nixie cannot confirm | nixie can report an unconfirmed payment without keeping the purchase open. |
