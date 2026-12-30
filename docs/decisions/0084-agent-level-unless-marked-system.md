# 0084: Memories, notes and moments belong to one agent unless marked system

- Date: 2026-12-30
- Decided by: the user
- Status: decided

## Decision

Each memory, note and moment belongs to the agent that made it, and other agents can't find or open
it. Marking it system lets every agent see it. The user sees everything. nixie takes whose an item
is from who made it, and stores nothing more to say so. What no agent made belongs to the original
agent. [What the assistant remembers](../architecture/assistant/memory.md#who-sees-an-item) says how
this is carried out.

## Why

- What the user tells one agent, and what an agent writes about itself, is that agent's by default,
  and sharing it takes one mark that one press takes back.
- Who made an item outlasts a forget of its words and a rebuild from the log.

## Rejected alternatives

| Option                                        | Why not                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------- |
| every agent reads every item                  | An agent reads what another wrote about itself as a note about itself.    |
| store an owner on each item, so it can move   | It keeps a second copy of who made the item, and marking covers the need. |
| give system items to nixie itself, not agents | A retired agent's items would need a new owner to keep the same rules.    |
