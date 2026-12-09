# 0015: nixie compacts conversation sessions

- Date: 2026-10-14
- Status: decided

## Decision

nixie compacts the conversation and disables the Agent SDK's automatic compaction. nixie keeps the
summary in the event log and uses it to open the next session.

## Why

- When you ask nixie to forget, nixie can erase the summary. If nixie loses the session, it can
  recover the summary from the event log.
- You can inspect the same summary that nixie uses to open a session.
- nixie sets the criteria the model uses to choose which decisions and unfinished work to carry into
  the next session.

## Rejected alternatives

| Option                                 | Why not                                                                    |
| -------------------------------------- | -------------------------------------------------------------------------- |
| Use the SDK's automatic compaction     | If nixie loses the SDK transcript, it loses any summary kept there alone.  |
| Use automatic compaction as a fallback | The SDK can hide a failure in nixie's compactor by compacting the session. |
