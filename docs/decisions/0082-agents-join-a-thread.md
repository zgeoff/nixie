# 0082: Agents join a thread and can participate together

- Date: 2026-12-28
- Decided by: the user
- Status: decided

## Decision

Start with one agent. Let the user add another to an ordinary thread. Both can receive the same
message, work concurrently, respond or stay silent. Keep each agent's own context, permissions and
pending actions. Changing a model preserves the agent.

## Why

The user can bring a specialist into an ongoing discussion without displacing the assistant already
there. With only one selected at a time, the user would have to switch agents to hear from both.
[Each agent keeps its own context in a thread](0081-conversation-and-work.md), so one can work while
the other replies.

## Rejected alternatives

| Option                                  | Why we rejected it                                                         |
| --------------------------------------- | -------------------------------------------------------------------------- |
| Replace the agent answering the thread  | Leaves unclear who owns prior context, pending actions and future replies. |
| Let only one participant work at a time | Prevents agents from gathering information and talking together.           |
