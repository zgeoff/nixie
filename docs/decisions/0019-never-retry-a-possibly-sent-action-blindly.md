# 0019: nixie limits retries when a send has no recorded outcome

- Date: 2026-11-22
- Updated: 2026-12-23
- Decided by: the user
- Status: decided

## Decision

When a send's attempt started and has no recorded outcome, nixie asks the feature's probe whether
the attempt landed. nixie first waits for the time the send declares in `settlesWithinMs`, a minute
by default, because some services show what they did only minutes later:

- `landed` records the send as done.
- `missing` means the service never got any attempt so far, so nixie attempts the send again with
  the same key.
- `unknown` means nixie can't tell. A send that is safe to repeat goes again after the retry delay.
  For any other send, the distribution's `whenUnknown` setting decides.

`whenUnknown` has one answer for a send that reads and one for a send that changes something. In the
standard distribution a read fails, and says that it got no answer. A change asks you, with the
choices retry, happened and drop. Once nixie no longer has the send's operation, only happened and
drop are left.

nixie asks nothing in these cases:

- When you forget an action whose send may have gone, nixie ends the send as abandoned and records
  that it may have gone.
- A payment that may have gone out is recorded as unconfirmed, and nixie never tries it again. The
  assistant can
  [record it as paid](../architecture/policy/payments.md#after-the-browser-stops-answering) when a
  page or receipt shows it went through.

After a restore, each send that waited in the copy counts as one whose attempt may have gone, so
nixie settles it by the steps above and never sends it as new.
[Decision 0079](0079-a-restored-store-starts-held.md) says what else a restore does.

Without a probe's `missing`, nixie retries only in two cases: when a repeat has no further effect,
such as a read, or when the service deduplicates by the send's key, the attempt is inside the
service's window and the store wasn't restored since. nixie keeps with each send the retry rule it
was queued with. When a release changes the rule, nixie follows the narrower of the two, because an
earlier attempt may have gone out under the old one. When you answer happened, nixie records the
send as done with no reply, confirmed by you. When the service answered but nixie can't record its
answer, the outcome is unknown, as when no answer came.

Before each attempt, nixie asks the policy again, and only a deny from the policy abandons the send.
When the policy or the action's impact throws, or the policy takes too long or gives no ruling, the
send waits. nixie asks again after 30 seconds, then after 2, 8 and 30 minutes, and then every 30
minutes for as long as the fault lasts. nixie records no ruling and counts no attempt for a fault,
or when nixie stops in the middle of the check. When nixie abandons a send after an attempt that the
service didn't plainly refuse, the outcome says that the send may have gone.

A send has five attempts. When the service turned down each one, nothing went out, so the send fails
and whoever asked hears why. When one may have gone out, `whenUnknown` decides, as it does for a
safe repeat that gets no answer three times in a row.

An attempt that throws `NeedsUserError` asks you for what the service needs
([decision 0002](0002-approvals.md) shows the question). It never counts as a failed try, so a
service that keeps asking never fails the action.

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
- A read that failed changed nothing, so it needs no question.
- Forgetting an action ends its pending send and withdraws its questions. The send and question
  records keep their own words under [decision 0072](0072-forget-is-narrow.md).
- nixie can't tell whether a payment went through, and a second attempt could charge you twice.
- nixie can't send an action again once its operation is gone, so it offers only the answers that
  settle the send.

## Rejected alternatives

| Option                                              | Why not                                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------- |
| Retry every attempt with no recorded outcome        | The service could carry out the same action twice.                                |
| Drop every attempt with no recorded outcome         | nixie could lose work without telling you if the service never received it.       |
| Ask you to try again or drop it after five refusals | Nothing went out, so the question only delays a failure that v1 reported at once. |
| Ask you about a read that got no answer             | The read changed nothing, and whoever asked can read again.                       |
