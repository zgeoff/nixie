# 0079: A restored store starts held

- Date: 2026-12-20
- Updated: 2026-12-23
- Decided by: the user
- Status: decided
- Not built yet: a restored send that never goes again by its key alone, in
  [Sends](../design/core/sends.md), and going back after a failed upgrade, in
  [Stored shapes](../design/core/stored-shapes.md)

## Decision

After you restore a store from a copy, no task, timer, approval or send runs until you resume nixie,
and the conversation still answers you. The restore holds them under the reason `kernel.restored`,
the same kind of hold as a pause, so the resume button in the banner across the app lifts both
together.

Each send that waited in the copy counts as one whose attempt may have gone. nixie settles it as
[decision 0019](0019-never-retry-a-possibly-sent-action-blindly.md) settles an unknown send. The
feature's probe says whether it landed. A send whose repeat has no further effect goes again.
Otherwise the distribution's `whenUnknown` setting decides, and nixie never sends again on the
strength of the key alone. Each approval that a hold kept in the copy is asked again.

Going back to the copy that nixie made before an upgrade that then failed isn't a restore. It holds
nothing, asks nothing and ends no session, because nothing ran since that copy. When a restore came
between the copy and the failed upgrade, the hold of that restore stays.

## Why

- A send that waited in the copy may have gone out after the copy was taken, so sending it as new
  could send it twice.
- A plain refusal gives a send's next attempt a new key, so a copy made before the refusal can hold
  an older key than the one that reached the service. The service can't drop that repeat.
- v1 pauses after a restore too.

## Rejected alternatives

| Option                                    | Why not                                                           |
| ----------------------------------------- | ----------------------------------------------------------------- |
| send each waiting send as one never tried | A send that went out after the copy was taken would go out twice. |
