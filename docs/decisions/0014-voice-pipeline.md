# 0014: GPT-Live speaks and nixie handles requests

- Date: 2026-10-25
- Updated: 2026-11-25
- Decided by: the owner
- Status: decided

## Decision

GPT-Live handles call audio. Nixie asks GPT-Live to respond to small talk. When GPT-Live passes a
factual question or request to nixie, nixie handles it. Set a call model to override your
conversation model. Nixie sends replies only to the original speech session, where GPT-Live reads
them aloud. Nixie drops pending replies when the call reconnects.

See [Calls](../architecture/channels/calls.md).

## Why

- Nixie can use its memory and apply its tool policy when you make a request during a call.
- GPT-Live answered quiet speech that Grok Voice missed (measured 2026-10).

## Rejected alternatives

| Option                                                        | Why not                                                                                                                            |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Require Claude for call requests                              | You could choose only Claude models.                                                                                               |
| Let Grok Voice answer requests and use tools directly         | Grok Voice would need direct access to nixie's memory and tool policy.                                                             |
| Use Grok Voice for speech and hand requests to nixie          | In tests with real speech, Grok Voice alone took longer than GPT-Live to start replying at the 90th percentile (measured 2026-10). |
| Use speech-to-text, have nixie answer, and use text-to-speech | With Piper, every pipeline started speaking too late or paused too often (measured 2026-10).                                       |
