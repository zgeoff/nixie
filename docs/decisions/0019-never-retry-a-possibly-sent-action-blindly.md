# 0019: nixie limits retries when a send has no recorded outcome

- Date: 2026-11-22
- Updated: 2026-12-20
- Decided by: the user
- Status: decided

## Decision

When a send's attempt started and has no recorded outcome, nixie asks the feature's probe whether
the attempt landed. nixie waits to ask until the time the send declares in `settlesWithinMs` has
passed since the attempt began, a minute by default, because some services show what they did only
minutes later:

- `landed` records the send as done.
- `missing` means the service never got the attempt, so nixie attempts the send again with the same
  key.
- `unknown`, or no probe, raises a question with the choices retry, happened and drop.

Without a probe's `missing`, nixie retries only when the service deduplicates by the send's key and
the attempt is inside the service's window, or when a repeat has no further effect, such as a read.
When you answer happened, nixie records the send as done with no reply, confirmed by you. Before
each attempt, nixie asks the policy again, and a deny abandons the send. When the service answered
but nixie can't record its answer, the outcome is unknown, as when no answer came.

An attempt that throws `NeedsUserError` changed nothing at the service, and asks you for what the
service needs. These attempts never count toward the retry limit, so a service that keeps asking
never fails the action.

In v1, the wallet closed an uncertain payment without asking and recorded a possible charge.

## Why

- An outside service can act before nixie records the outcome.
- nixie can't undo some duplicate actions, such as a second email.

## Rejected alternatives

| Option                                       | Why not                                                                                |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| Retry every attempt with no recorded outcome | The service could carry out the same action twice.                                     |
| Drop every attempt with no recorded outcome  | nixie could lose work without telling you if the service never received it.            |
| Ask about every unknown payment outcome      | nixie can mark an unsent payment as failed or record a possible charge without asking. |
