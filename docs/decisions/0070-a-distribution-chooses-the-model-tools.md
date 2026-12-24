# 0070: A distribution chooses the tool sets its model uses

- Date: 2026-12-17
- Updated: 2026-12-24
- Decided by: the user
- Status: decided

## Decision

A tool set is one way for a model to use nixie's operations: the regular tools, one for each
operation, or `execute` and the two tools that go with it, for scripts. Each tool set stands by
itself, and none knows of another. A distribution lists the ones it wants, and a tool set that it
leaves out leaves nothing behind.

The standard distribution lists both, because it shows everything that nixie can do. The small
distribution lists `execute` alone. Only a test lists the regular tools alone. Each of these three
choices passes the assistant journeys in both apps, and adding another tool set changes neither the
regular tools nor `execute`.

## Why

- Scripts need a lot of mechanical design, such as the replay of a program, so they test the
  contracts hard. Regular tools alone can hide a flaw in a contract.
- Each distribution can weigh the two for its own models.
- When one tool set wraps another, a distribution that wants one still builds both, and a third tool
  set has to know of each.

## Rejected alternatives

| Option                                               | Why not                                                                                         |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `execute` as the only way in, for every distribution | It commits every distribution to an untested path.                                              |
| regular tools as the only way in                     | They alone can hide a flaw in a contract.                                                       |
| `execute` added on top of the regular tools          | It hides tools that were built anyway, and shows the operations of scripts as three more tools. |
| both tool sets in every distribution                 | No app then proves that a tool set stands by itself.                                            |
