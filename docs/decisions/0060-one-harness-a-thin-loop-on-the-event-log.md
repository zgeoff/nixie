# 0060: One model harness on the event log

- Date: 2026-12-08
- Updated: 2026-12-23
- Decided by: the user
- Status: decided

## Decision

Use one harness for conversations and tasks across supported models and plan logins. The host runs
the model loop and keeps the transcript in the event log. The loop runs one step of a thread at a
time, which the threads service starts when a message or a time wakes the thread. A sandbox guest
sends each request and reads the provider's response. The guest keeps no turn state between
requests. After a crash, the host can resume a turn from the log. It asks for each cut tool call
again under the call's key, as [decision 0068](0068-an-action-runs-once-under-its-callers-key.md)
describes, so an action that ran gives its result and never runs twice. Each harness is an adapter
that implements the agent layer's harness contract, and the model APIs it reaches are its settings.

See
[event log storage and replay](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/core/event-log.md).

## Why

- The host recovers turns and compacts conversations the same way for each model on the harness.
- nixie can back up and restore the transcript with the log and erase its protected content by
  removing record keys.
- The host can replace a failed guest without needing its state.

## Rejected alternatives

| Option                                              | Why not                                                                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Use a durable agent library with its own transcript | The library can repeat tool calls if its restored transcript predates the log.                    |
| Keep the model loop in the sandbox                  | If the guest crashes before reporting turn state, that state could be lost.                       |
| Maintain separate harnesses                         | Developers would still need separate code paths depending on whether a harness supports sessions. |
