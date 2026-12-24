# 0070: A distribution chooses the surfaces its model uses

- Date: 2026-12-17
- Updated: 2026-12-24
- Decided by: the user
- Status: decided

## Decision

A surface is one way for a model to use nixie's operations: the regular tools, or `execute`, which
runs a script. Each surface stands by itself, and none knows of another. A distribution lists the
ones it wants, and a surface that it leaves out leaves nothing behind.

The standard distribution lists both, because it shows everything that nixie can do. The small
distribution lists `execute` alone. The regular tools alone stay as a test. Each of the three passes
the assistant journeys in both apps, and a third surface needs no change to either.

## Why

- Scripts need a lot of mechanical design, such as the replay of a program, so they test the
  contracts hard. Regular tools alone can hide a flaw in a contract.
- Each distribution can weigh the two for its own models.
- When one surface wraps another, a distribution that wants one still builds both, and a third
  surface has to know of each.

## Rejected alternatives

| Option                                               | Why not                                                                                         |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `execute` as the only way in, for every distribution | It commits every distribution to an untested path.                                              |
| regular tools as the only way in                     | They alone can hide a flaw in a contract.                                                       |
| `execute` added on top of the regular tools          | It hides tools that were built anyway, and shows the operations of scripts as three more tools. |
| both surfaces in every distribution                  | No app then proves that a surface stands by itself.                                             |
