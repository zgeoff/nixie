# 0012: Per-task limits in nixie; caps outside nixie cover overall spending

- Date: 2026-10-09
- Updated: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

The tasks feature enforces your limits on turns and dollars for each task run, and shows each as a
limit you can raise. Caps outside nixie cover overall spending. The kernel keeps no spending meter.

A limit never becomes a question. A task that reaches a limit refuses or waits, and you raise the
limit as an ordinary action.

## Why

- One task can run away, so each task needs its own limit.
- Caps outside nixie already cover overall spending, and a copy in nixie would only drift from them.

## Rejected alternatives

| Option                                                          | Why not                                                                  |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A second spending meter in the kernel                           | Caps outside nixie already cover overall spending.                       |
| The gateway enforces every limit, with the provider's as backup | The two limits drift, and the provider sees charges the gateway misses.  |
| Rely on the model SDK's budget cap                              | The SDK runs in the sandbox where the assistant reads untrusted content. |
