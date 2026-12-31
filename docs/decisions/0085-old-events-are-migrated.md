# 0085: Old events are migrated

- Date: 2026-12-31
- Decided by: the user
- Status: decided

## Decision

When a release changes the shape of a stored event, it rewrites the old events to the new shape
once, as it starts. The code then reads only today's shape. The log can change how it stores an
event, but never what the event says. See
[event migrations](../architecture/platform/event-log.md#event-migrations) for how this works.

An agent can forget to add the migration. The old events stay intact, so the next release can add
it.

## Why

- While the log never changed after a write, each reader had to accept every shape that an event
  ever had, and that code only grew.
- nixie is one small database that one app uses, and it stops for an upgrade, so it can rewrite the
  log at once.

## Rejected alternatives

| Option                                    | Why not                                                                |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| convert an old event each time it is read | The code for every old shape stays for good, and runs on every read.   |
| keep sample databases of older releases   | They show that a reader broke, and the reader still takes every shape. |
