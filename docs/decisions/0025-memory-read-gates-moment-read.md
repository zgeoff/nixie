# 0025: Opening a moment doesn't need memory

- Date: 2026-11-17
- Updated: 2026-12-31
- Decided by: the user
- Status: decided

## Decision

An agent with its memory setting off can open a kept moment, like one with the setting on. The
setting covers only what nixie puts in front of the agent from memory, and takes no tool away. The
moment read tool opens a moment from another thread for an agent that can't read the log.
[What the assistant remembers](../architecture/assistant/memory.md#who-sees-an-item) says which
moments an agent can open.

## Why

- Moments don't depend on memory.
- An agent may need to inspect what is saved without nixie showing it to the agent at each turn.
- A moment can be read without access to the rest of its thread.

## Rejected alternatives

| Option                                       | Why not                                                                    |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| opening a kept moment needs memory           | It makes a setting about what nixie shows the agent also decide its tools. |
| Base access to kept moments on the log grant | An agent with no log access would lose access to kept moments.             |
| Read kept moments only on the agent's thread | The moment read tool would stop opening conversation moments.              |
