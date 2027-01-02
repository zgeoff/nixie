# 0084: Mark memories, notes and moments as system to share them

- Date: 2026-12-30
- Updated: 2027-01-03
- Decided by: the user
- Status: decided

## Decision

Each agent can see the
[memories, notes and moments](../architecture/assistant/memory.md#who-sees-an-item) it made and any
item marked system. The user sees everything. When nixie imported agents, it marked items that
predated them as system and kept the record of who wrote each item.

## Why

- By default, an agent keeps what the user tells it and what it writes about itself private from
  other agents. The user can mark an item as system to share it and undo that choice in one press.
- No agent has a special claim on older items. Marking them system makes them available to every
  agent without changing who wrote them.

## Rejected alternatives

| Option                                        | Why not                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| give the first agent every item no agent made | Creating one agent first would give it access to records the others cannot see. |
| every agent reads every item                  | An agent could mistake another agent's description of itself for its own.       |
| store an owner on each item, so it can move   | This duplicates the author record. Marking an item as system shares it.         |
| give system items to nixie itself             | A system item stays system after its agent is retired, with no new owner.       |
