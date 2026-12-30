# 0014: Let the speech model answer calls directly

- Date: 2026-10-25
- Updated: 2026-12-30
- Decided by: the user
- Status: decided

## Decision

Use a native speech model for both sides of the [call](../architecture/connections/calls.md). Keep
each call on its own thread. Open the speech session with recent chat as background. For an agent
with shared memory, end the session's instructions with the memory index. The conversation can send
a brief, and the speech model can ask for relevant history. Keep tools, approvals and the transcript
on the host. Send longer jobs to the [loop](0060-one-harness-a-thin-loop-on-the-event-log.md).

## Why

- Callers can hear an answer without waiting for a second model to interpret every request.
- Callers can pick up a recent chat topic without explaining it again or waiting for the model to
  look it up.
- The speech model knows what it can look up, and the agent can already recall those memories on a
  call. The cost is that the index's short lines go to the speech service on every connection, and a
  line can hold the whole text of a short memory.
- The host can enforce the same tool rules across providers.

## Rejected alternatives

| Option                                                 | Why we dropped it                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Have GPT-Live pass requests to a separate call model   | Callers waited for two models on ordinary questions.                                                         |
| Share the conversation thread                          | The speech model would inherit old topics and write replies into the same history as the conversation model. |
| Chain transcription, a text model and speech synthesis | In October 2026, trials with Piper started speaking too late or paused too often.                            |
