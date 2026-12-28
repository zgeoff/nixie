# 0015: nixie compacts conversation sessions

- Date: 2026-10-14
- Updated: 2026-12-14
- Decided by: the user
- Status: decided

## Decision

The host decides when to compact the transcript and asks the model for a summary. nixie keeps
compaction summaries in the event log and uses them to open a fresh transcript.

The [conversation](../architecture/assistant/conversation.md#when-the-history-grows) stays intact.
The [host](0060-one-harness-a-thin-loop-on-the-event-log.md) now keeps the transcript itself. For
the original session design, see
[when and how nixie compacts](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/core/conversation-turns.md#compaction).

## Why

- If nixie loses a session, it can recover a readable summary from the event log.
  [Forgetting a memory](0072-forget-is-narrow.md) leaves any words the summary copied from it
  intact.
- You can inspect the same summary that nixie uses to open a session.
- nixie sets the criteria the model uses to choose which decisions and unfinished work to carry into
  the next session.

## Rejected alternatives

| Option                                 | Why not                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------- |
| Use the SDK's automatic compaction     | If nixie loses the SDK transcript, it loses any summary stored only there. |
| Use automatic compaction as a fallback | The SDK can hide a failure in nixie's compactor by compacting the session. |
