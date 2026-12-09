# 0003: The host runs the model loop and a sandbox reads provider responses

- Date: 2026-10-07
- Updated: 2026-12-08
- Decided by: the owner
- Status: decided

## Decision

Run the model loop and enforce tool policy on the host for the planned
[thin model harness](0060-one-harness-a-thin-loop-on-the-event-log.md). A sandbox reads the
provider's response stream through the broker. The host validates guest reply frames against their
schema.

## Why

- After a guest crash, the host can resume the interrupted turn from the event log.
- The code that parses provider responses for the loop runs outside the host, in the sandbox.
- The guest needs only a stand-in credential.

## Rejected alternatives

| Option                                                         | Why not                                                                  |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Run the whole loop in the sandbox                              | If the sandbox crashes, it could lose any turn state it hasn't reported. |
| Run the whole loop on the host and sandbox only code execution | The host would parse provider replies for the loop.                      |
| Let built-in tools act for the assistant                       | Built-in tools could act outside nixie's policy checks.                  |
