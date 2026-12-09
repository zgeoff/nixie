# 0003: Parse model provider responses in a sandbox

- Date: 2026-10-07
- Updated: 2026-12-08
- Decided by: the user
- Status: decided

## Decision

For each model harness, read the provider's response stream in a sandbox. Give the guest a stand-in
credential and keep the real credential behind the broker. Accept a model reply on the host only if
its frame passes schema validation. Run nixie's tools on the host and check each call under
[nixie's tool policy](0059-the-rules-are-the-consent.md).

Run the Agent SDK and Codex model loops in sandboxes. When the
[thin model harness](0060-one-harness-a-thin-loop-on-the-event-log.md) first serves a role, run its
loop on the host and keep the transcript in the event log. Use a sandbox guest to send each model
request and return the answer. The guest keeps no turn state between requests.

## Why

- If a guest crashes, the host can resume the thin harness's interrupted turn from the event log.
- Parse provider responses in a sandbox to isolate the parser from the host.

## Rejected alternatives

| Option                                                         | Why not                                                              |
| -------------------------------------------------------------- | -------------------------------------------------------------------- |
| Require every model loop to run in a sandbox                   | If the guest crashes, it can lose any turn state it hasn't reported. |
| Run the whole loop on the host and sandbox only code execution | The host would parse provider replies for the loop.                  |
| Let built-in tools act for the assistant                       | Built-in tools could act outside nixie's policy checks.              |
