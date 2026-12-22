# 0071: A narrow agent layer in the core tier

- Date: 2026-12-17
- Updated: 2026-12-23
- Decided by: the user
- Status: decided

## Decision

A core-tier agent package holds the model loop and the contracts the loop consumes: context sources,
tool instructions and the harness contract. A feature, an adapter or the distribution implements
each one. The loop is the agent's own. A feature lists the agent in its uses to have a model run its
threads. The threads service, a core-tier package beneath the agent, owns the threads, delivers
every message to them and wakes them, so a thread can also run with no model. The harness is an
adapter that implements the harness contract, and a distribution plugs in the one it wants. Tool
definitions come from the operations, dispatch goes through a capability, and the layer holds no
roles. Tool instructions name operations, never tool names, because
[each distribution chooses the tools the model sees](0070-a-distribution-chooses-the-model-tools.md).

## Why

- A contract that many features plug into drifts when each side declares its own copy. v2's tool
  spec had a copy in each of 7 packages, and one copy lost a field (counted 2026-12).
- The loop is part of what an agent is. The part worth replacing is the harness, which decides how a
  request reaches a model.

## Rejected alternatives

| Option                                          | Why not                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| ports declared only by each consumer            | The copies drift, as the tool spec did.                                               |
| a loop that owns tool specs, dispatch and roles | Operations and capabilities already hold those, so the loop would keep a second copy. |
| the loop in a package of its own                | A second loop could reuse the contracts, but the loop is part of what an agent is.    |
