# 0014: Let the speech model answer calls directly

- Date: 2026-10-25
- Updated: 2026-12-14
- Decided by: the user
- Status: decided
- Not built yet: [Calls](../design/features/calls.md)

## Decision

Use a native speech model for both sides of the
[call](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/channels/calls.md).
Keep each call on its own thread. The conversation can send a brief, and the speech model can ask
for relevant history. Keep tools, approvals and the transcript on the host. Send longer jobs to the
[loop](0060-one-harness-a-thin-loop-on-the-event-log.md).

## Why

- Callers can hear an answer without waiting for a second model to interpret every request.
- A new call can start on a different topic without inheriting the text conversation.
- The host can enforce the same tool rules across providers.

## Rejected alternatives

| Option                                                 | Why we dropped it                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Have GPT-Live pass requests to a separate call model   | Callers waited for two models on ordinary questions.                                                         |
| Share the conversation thread                          | The speech model would inherit old topics and write replies into the same history as the conversation model. |
| Chain transcription, a text model and speech synthesis | In October 2026, trials with Piper started speaking too late or paused too often.                            |
