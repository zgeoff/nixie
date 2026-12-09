# 0003: The host runs the model loop and a sandbox reads provider responses

- Date: 2026-10-07
- Updated: 2026-12-08
- Decided by: the owner
- Status: decided

## Decision

In the [thin model harness](0060-one-harness-a-thin-loop-on-the-event-log.md), the host runs the
model loop and checks tool calls against nixie's policy. A sandbox reads the provider's response
stream with a brokered credential. The host accepts only response frames that match the schema.

## Why

- If the sandbox stops mid-turn, the host can resume the turn from its own log.
- The sandbox isolates the code that reads the provider's stream from the host.
- The broker keeps the provider's credential out of the sandbox.

## Rejected alternatives

| Option                                                         | Why not                                                                |
| -------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Run the whole loop in the sandbox                              | If the sandbox crashes, any turn state it hasn't reported can be lost. |
| Run the whole loop on the host and sandbox only code execution | The host would read the provider's raw response stream.                |
| Let built-in tools act for the assistant                       | Those actions would bypass nixie's policy checks.                      |
