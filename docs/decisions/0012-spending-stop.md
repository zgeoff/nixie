# 0012: Model providers enforce spending limits where they can

- Date: 2026-10-09
- Updated: 2026-12-08
- Decided by: Not recorded
- Status: decided

## Decision

When a provider can enforce a [spending limit](./0059-the-rules-are-the-consent.md), nixie relies on
that limit. Otherwise, nixie enforces the limit through its model gateway on the host. The gateway
refuses requests when it cannot account for spending.

## Why

- A provider can enforce its limit even on charges the gateway never sees.
- Keep the gateway on the host because the assistant reads untrusted content inside the sandbox.

## Rejected alternatives

| Option                                                                             | Why not                                                                       |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Require a gateway limit for all model spending and use provider limits as a backup | A second limit can drift from the one the provider enforces.                  |
| Rely only on provider limits                                                       | Spending goes uncapped where a provider cannot enforce a limit.               |
| Rely on the model SDK's budget cap                                                 | The SDK runs in the same sandbox where the assistant reads untrusted content. |
| Check spending only between steps                                                  | A single turn can keep making model requests after reaching the limit.        |
