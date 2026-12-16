# 0012: The host gateway caps model spending only where the provider cannot

- Date: 2026-10-09
- Updated: 2026-12-08
- Decided by: the user
- Status: decided

## Decision

Set each model spending limit once. Use the provider's limit when the provider can stop the spending
you want to cap. nixie's model gateway on the host enforces a limit only where no provider can, and
it refuses new model requests when it cannot account for spending.

See
[the model gateway](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/policy/model-gateway.md)
for how it counts and refuses.

## Why

- The provider can enforce a limit on charges the gateway never sees, so a copy in nixie would only
  drift from it, as [the decision that the rules are the consent](0059-the-rules-are-the-consent.md)
  says.
- The gateway runs on the host, outside the sandbox where the assistant reads untrusted content, so
  that content can't turn it off.

## Rejected alternatives

| Option                                                          | Why not                                                                  |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| The gateway enforces every limit, with the provider's as backup | The two limits drift, and the provider sees charges the gateway misses.  |
| Rely only on provider limits                                    | Spending has no cap where a provider can't enforce one.                  |
| Rely on the model SDK's budget cap                              | The SDK runs in the sandbox where the assistant reads untrusted content. |
| Check spending only between steps                               | Once spending reaches the limit, a turn can keep making model requests.  |
