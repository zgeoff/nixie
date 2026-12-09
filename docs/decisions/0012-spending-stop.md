# 0012: The model spending stop runs in the host gateway

- Date: 2026-10-09
- Updated: 2026-12-09
- Decided by: Not recorded
- Status: decided

## Decision

When you enable the spending stop, nixie's gateway on the host enforces model spending limits. Any
account limit the provider enforces still applies. The gateway stops forwarding model requests when
it cannot account for spending.

See [model gateway routing and accounting](../architecture/policy/model-gateway.md).

## Why

- A provider can enforce its limit even on charges the gateway never sees.
- Keep the gateway on the host because the assistant reads untrusted content inside the sandbox.

## Rejected alternatives

| Option                             | Why not                                                                                         |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- |
| Rely only on provider limits       | If a provider cannot enforce a limit, spending has no cap.                                      |
| Rely on the model SDK's budget cap | The SDK runs in the same sandbox where the assistant reads untrusted content.                   |
| Check spending only between steps  | Once spending reaches the limit, the assistant can keep making model requests in the same turn. |
