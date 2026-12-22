# 0019: nixie limits retries when a send has no recorded outcome

- Date: 2026-11-22
- Updated: 2026-12-23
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
- `unknown` means nixie can't tell, so it asks you, with the choices retry, happened and drop. Once
  you forget the action, or nixie no longer has its operation, only happened and drop are left. A
  send that is safe to repeat, such as a read, is attempted again after the retry delay instead.

After a restore, each send that waited in the copy counts as one whose attempt may have gone, so
nixie settles it by the steps above and never sends it as new.
[Decision 0079](0079-a-restored-store-starts-held.md) says what else a restore does.

Without a probe's `missing`, nixie retries only when the service deduplicates by the send's key and
the attempt is inside the service's window, or when a repeat has no further effect, such as a read.
Otherwise an unknown outcome asks you at once. nixie keeps with each send the retry rule it was
queued with. When a release changes the rule, nixie follows the narrower of the two, because an
earlier attempt may have gone out under the old one. When you answer happened, nixie records the
send as done with no reply, confirmed by you. When the service answered but nixie can't record its
answer, the outcome is unknown, as when no answer came.

Before each attempt, nixie asks the policy again, and only a deny from the policy abandons the send.
When the policy or the action's impact throws, or the policy takes too long or gives no ruling, the
send waits. nixie asks again after 30 seconds, then after 2, 8 and 30 minutes, and then every 30
minutes for as long as the fault lasts. nixie records no ruling and counts no attempt for a fault,
or when nixie stops in the middle of the check. When nixie abandons a send after an attempt that the
service didn't plainly refuse, the outcome says that the send may have gone.

When the service turns down all five attempts, nothing went out, so the send fails, as in v1, and
whoever asked hears why. When one of five attempts may have gone out, nixie asks you. A safe repeat
that comes back unknown three times in a row asks you too. An attempt that throws `NeedsUserError`
changed nothing at the service, and asks you for what the service needs
([decision 0002](0002-approvals.md) shows the question). Such an attempt never counts as a failed
try, so a service that keeps asking never fails the action.

This record doesn't decide payments. In v1, the wallet closed an uncertain payment without asking
and recorded a possible charge. Whether a payment with an unknown outcome raises the same question
as any other send is open, and waits for you to decide when the wallet is ported.

[Decision 0067](0067-the-kernel-owns-sends.md) says who owns sends. The send contract, with
`settlesWithinMs` and the probe, is in
[`modules/kernel/src/sends/types.ts`](../../modules/kernel/src/sends/types.ts), and `NeedsUserError`
is in
[`modules/kernel/src/authoring/needs-user-error.ts`](../../modules/kernel/src/authoring/needs-user-error.ts).

## Why

- An outside service can act before nixie records the outcome.
- nixie can't undo some duplicate actions, such as a second email.
- A policy check that breaks or is cut short isn't one of your rules refusing the send, so the send
  waits until a check can rule on it.
- Without a warning, you could believe an abandoned send never went when it may have.
- nixie can't send an action again once you forget it or its operation is gone, so it offers only
  the answers that settle the send.

## Rejected alternatives

| Option                                              | Why not                                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------- |
| Retry every attempt with no recorded outcome        | The service could carry out the same action twice.                                |
| Drop every attempt with no recorded outcome         | nixie could lose work without telling you if the service never received it.       |
| Ask you to try again or drop it after five refusals | Nothing went out, so the question only delays a failure that v1 reported at once. |
