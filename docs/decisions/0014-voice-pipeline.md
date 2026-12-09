# 0014: GPT-Live speaks and nixie handles requests

- Date: 2026-10-25
- Updated: 2026-11-26
- Decided by: the user
- Status: decided

## Decision

GPT-Live handles call audio. Nixie instructs GPT-Live to answer small talk and pass factual
questions and requests to nixie. Nixie handles each question or request in a call turn. For those
turns, nixie uses the call model you set or defaults to your conversation model. GPT-Live speaks
nixie's reply in the speech session where you made the request. Nixie drops pending replies when the
call reconnects.

See [Calls](../architecture/channels/calls.md).

## Why

- When you make a request during a call, nixie can use its memory and apply its tool policy.
- GPT-Live answered quiet speech that Grok Voice missed (measured 2026-10).

## Rejected alternatives

| Option                                                        | Why not                                                                                                                            |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Require Claude for call requests                              | You could choose only Claude, even though nixie can use its memory and apply its tool policy with other supported call models.     |
| Let Grok Voice answer requests and use tools directly         | Grok Voice would need direct access to nixie's memory and tool policy.                                                             |
| Use Grok Voice for speech and hand requests to nixie          | In tests with real speech, Grok Voice alone took longer than GPT-Live to start replying at the 90th percentile (measured 2026-10). |
| Use speech-to-text, have nixie answer, and use text-to-speech | With Piper, every pipeline started speaking too late or paused too often (measured 2026-10).                                       |
