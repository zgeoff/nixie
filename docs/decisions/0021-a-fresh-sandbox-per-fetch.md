# 0021: Run each network fetch in a fresh sandbox

- Date: 2026-11-22
- Decided by: Not recorded
- Status: decided

## Decision

nixie starts a fresh sandbox for each queued network fetch.

## Why

- Code that takes control of the fetcher cannot read another fetch's URLs or files from the sandbox.

## Rejected alternatives

| Option                                      | Why not                                                                                                                                        |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Reuse a sandbox and replace it periodically | A compromised fetcher can read URLs from later fetches until nixie replaces the sandbox.                                                       |
| Keep a warm pool of single-use sandboxes    | Idle sandboxes use memory. Starting a fresh sandbox and running its first command took a median of 1.24 s (measured on impd 2.8.3 in 2026-10). |
