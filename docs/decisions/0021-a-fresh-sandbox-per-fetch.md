# 0021: Keep fetch sandboxes single-use

- Date: 2026-10-22
- Updated: 2026-12-28
- Decided by: the user
- Status: decided

## Outcome

nixie still uses each of these sandboxes once, but no longer fetches from inside one. The server
requests the page and follows its redirects. It then opens a fresh sandbox with no network, which
turns the HTML or other text that the site sent into the text and links the assistant reads. The
server handles pictures without this sandbox.
[Reading a web page](../architecture/connections/web-pages.md) describes the current design.

## Decision at the time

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
