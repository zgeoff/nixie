# 0067: The kernel owns sends, with a probe from the feature

- Date: 2026-12-17
- Updated: 2026-12-23
- Decided by: the user
- Status: decided
- Not built yet: web fetch, in [Web search and fetch](../design/features/web-search-and-fetch.md),
  and the new key after a refusal, in [Sends](../design/core/sends.md)

## Decision

An operation whose impact lists a destination declares a send, and the kernel refuses the action
otherwise. The send's intent commits with the action. After the commit, the kernel's send worker
makes each attempt outside any transaction, under a key made from the action and the send's place in
it. A plain refusal gives the next attempt a new key, because a service may replay its refusal under
the old one. The key stays when an earlier attempt under it may have gone. The feature supplies the
attempt, an optional probe, how long the service takes to show what it did, and the step that
records the outcome, whose return becomes the action's result. The kernel owns the intent, the
attempts, the outcomes, the sweep at start and the questions about an unknown outcome.

[`modules/kernel/src/sends/types.ts`](../../modules/kernel/src/sends/types.ts) defines the send
contract, including the probe, and
[`modules/kernel/src/types.ts`](../../modules/kernel/src/types.ts) defines an operation's `prepare`
step.

Sends carry outward effects that must never take effect twice. The key a caller passes so that a
repeated call returns the first action's result is a separate mechanism, which
[decision 0068](0068-an-action-runs-once-under-its-callers-key.md) describes. The model loop never
uses sends. Web fetch is the first real user of sends.

## Why

- One mechanism holds the rules on retries and unknown outcomes for every outward feature, as
  [decision 0019](0019-never-retry-a-possibly-sent-action-blindly.md) sets them.
- An attempt made after commit never reaches a service for an action that rolled back.
- Model requests stream and run on every turn, so they don't fit a send. A web fetch is a plain
  request and reply with a real use.

## Rejected alternatives

| Option                                   | Why not                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| a queue that each outward feature builds | Each feature would copy the rules on retries and unknown outcomes, and could get them wrong.          |
| sending in `prepare`                     | `prepare` can be thrown away, so a send there could reach a service for an action that never commits. |
| the model loop as the first user         | Model requests are an odd fit and would bend the send contract.                                       |
