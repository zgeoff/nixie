# 0060: One model harness on the event log

- Date: 2026-12-08
- Decided by: the owner
- Status: decided

## Decision

nixie adopts one harness for all models and plan logins. The host runs the model loop and keeps the
transcript in the event log. A sandbox guest sends each request and reads the provider's response.
The guest keeps no state between requests. After a crash, the host resumes interrupted turns from
the log and reuses recorded tool results.

## Why

- The harness resumes turns and compacts conversations the same way for every model.
- nixie can back up, restore and erase transcript records under the same rules as the rest of the
  event log.
- The host can replace a failed guest without needing any state from that guest.

## Rejected alternatives

| Option                                              | Why not                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| Use a durable agent library with its own transcript | The library can repeat tool calls if its restored transcript predates the log. |
| Keep the model loop in the sandbox                  | The host would have to recover the turn state the guest held between reports.  |
| Maintain separate harnesses                         | Developers would build session-dependent features for each harness.            |
