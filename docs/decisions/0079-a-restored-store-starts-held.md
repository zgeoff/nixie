# 0079: A restored store starts held

- Date: 2026-12-20
- Updated: 2026-12-20
- Decided by: the user
- Status: decided

## Decision

After you restore a store from a copy, no task, timer, approval or send runs until you resume nixie,
and the conversation still answers you. The restore holds them under the reason `kernel.restored`,
the same kind of hold as a pause, so the resume button in the banner across the app lifts both
together.

Each send that waited in the copy counts as one whose attempt may have gone. nixie settles it as
[decision 0019](0019-never-retry-a-possibly-sent-action-blindly.md) settles an unknown send: the
feature's probe says whether it landed, a send that is safe to repeat goes again under its own key,
and otherwise nixie asks you. Each approval that a hold kept in the copy is asked again.

## Why

- A send that waited in the copy may have gone out after the copy was taken, so sending it as new
  could send it twice.
- A send's key comes from its action, so a send approved again after a restore reaches the service
  under the same key, and a service that drops repeats drops it.
- v1 pauses after a restore too.

## Rejected alternatives

| Option                                    | Why not                                                           |
| ----------------------------------------- | ----------------------------------------------------------------- |
| send each waiting send as one never tried | A send that went out after the copy was taken would go out twice. |
