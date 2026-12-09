# 0014: GPT-Live speaks and nixie handles requests

- Date: 2026-10-11
- Updated: 2026-11-26
- Decided by: the owner
- Status: decided

## Decision

GPT-Live handles call audio and answers small talk. Nixie answers factual questions and handles
requests. Nixie uses the call model for both and falls back to the conversation model when you
haven't set a call model. GPT-Live speaks nixie's replies.

## Why

- Nixie can use its memory and apply its tool policy when you make a request during a call.
- GPT-Live answered quiet speech that Grok Voice missed (measured 2026-10).

## Rejected alternatives

| Option                                                        | Why not                                                                                                                      |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Require Claude for call requests                              | You could no longer choose which model answers calls.                                                                        |
| Let Grok Voice answer requests and use tools directly         | Grok Voice would handle requests without nixie's memory or tool policy.                                                      |
| Use Grok Voice for speech and hand requests to nixie          | In tests with real speech, Grok Voice waited longer than GPT-Live before speaking at the 90th percentile (measured 2026-10). |
| Use speech-to-text, have nixie answer, and use text-to-speech | In tests with Piper, replies took too long to start or paused mid-reply (measured 2026-10).                                  |
