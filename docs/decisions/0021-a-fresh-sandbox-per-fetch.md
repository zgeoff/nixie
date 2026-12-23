# 0021: Keep fetch sandboxes single-use

- Date: 2026-10-22
- Decided by: the user
- Status: decided
- Not built yet: [Web search and fetch](../design/features/web-search-and-fetch.md)

## Decision

Run each queued fetch in a fresh sandbox.

See
[how fetch sandboxes work](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/connectors/outbound-requests.md#the-fetch-sandbox).

## Why

- Keep fetches in separate sandboxes so a compromised fetcher cannot read another fetch's URLs or
  files in the same sandbox.

## Rejected alternatives

| Option                                      | Why not                                                                                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reuse a sandbox and replace it periodically | A compromised fetcher can read URLs from later fetches in the same sandbox.                                                                              |
| Keep a warm pool of single-use sandboxes    | Awake sandboxes use memory. With a warm boot template, the median time to the first command in a fresh sandbox was 1.24 s on impd 2.8.3 in October 2026. |
