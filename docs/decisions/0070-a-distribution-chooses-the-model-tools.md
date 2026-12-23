# 0070: A distribution chooses the tools the model sees

- Date: 2026-12-17
- Decided by: the user
- Status: decided
- Not built yet: the typed client, in [Scripts](../design/core/scripts.md)

## Decision

Each distribution chooses what the model sees: regular tools, a typed client behind one execution
tool, or both. The distribution generates each from the operations the assistant's capability
reaches. The standard distribution offers both from the same operations, with little wiring for
each.

The acceptance test of the architecture is one distribution that offers both, where each passes the
assistant journeys. Offering both takes little code from the distribution author or the feature
author.

## Why

- The typed client needs a lot of mechanical design, such as replay of a script, so it tests the
  contracts hard. Regular tools alone can hide a flaw in a contract.
- Each distribution can weigh the two for its own models.

## Rejected alternatives

| Option                                           | Why not                                            |
| ------------------------------------------------ | -------------------------------------------------- |
| one execution tool as the only way in            | It commits every distribution to an untested path. |
| regular tools as the only way in                 | They alone can hide a flaw in a contract.          |
| a second distribution with only the typed client | It doesn't test both over the same operations.     |
