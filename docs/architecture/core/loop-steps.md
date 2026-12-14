# Loop steps

A turn can span several [task steps](./tasks.md#claims-and-leases). Under each lease, the host can
store one answer to a turn request and run the tools the model called. After a crash the host can
spend a step finishing those calls without asking the model anything. The host tracks progress in
the [event log](./event-log.md), so a replacement guest needs no state from its predecessor.

```mermaid
flowchart TD
    Claim[Claim a step] --> Read{What did the step store?}
    Read -->|No answer| Ask[Ask the loop guest]
    Read -->|Unfinished calls| Round[Settle the round]
    Read -->|Complete answer and results| Commit[Commit the step]
    Ask -->|Answer with calls| Round
    Ask -->|Answer without calls| Commit
    Round --> Commit
    Commit -->|Turn continues| Claim
    Commit -->|Turn ends| Wait[Wait for work]
```

A round consists of the calls in one assistant message and their results.
[Transcript records](./loop-records.md) preserve the input the host prepared. The
[guest](./loop-guest.md) handles a single request. See
[Conversation turns](./conversation-turns.md#compaction) for when the host can also ask for a
summary.

## Recovery after a crash

To find unfinished work, the host reads the records since the last step commit. To count requests
and identify the inbox messages the turn took, it reads back to the last turn end. Counting only the
current step would let the model exceed its call limit by asking for tools on each step.

Before sending a request, the host records its purpose and the hash of the input. If a crash leaves
that request open, the next holder of the lease marks it interrupted before trying again. The
provider can bill both attempts. When storing an answer or failure, the host checks both the lease
and the open request in the same transaction. A late answer cannot replace the outcome another step
stored.

## Tool calls

The host identifies a call by the sequence of the assistant message and the call's position in it.
Two calls with identical arguments can have different purposes. The host settles calls in order,
using the evidence for that position.

| What the host finds                              | What it does                                            | Why                                                      |
| ------------------------------------------------ | ------------------------------------------------------- | -------------------------------------------------------- |
| A result                                         | Reuse the result                                        | The host stored the result and its model input together. |
| A call record without a result                   | Look up the action or open proposal                     | Running the tool again could repeat an effect.           |
| A call in a readable message with no call record | Apply the current policy and run the normal tool checks | The host has yet to record an intent.                    |
| An unreadable message with no call record        | Drop the unstarted call                                 | The host no longer has the arguments.                    |

If the host cannot establish an outcome, it tells the model to check before calling again. The
[action queue](./actions.md#attempts) handles interrupted attempts separately. When a model repeats
a queued action, the queue checks the action hash across the steps of the turn. An equal action from
another turn can count again once it has settled. In a
[crash test with a simulated queue](https://github.com/zgeoff/nixie/blob/352800bfc99d6f8ee8bb3de74cf87224f0462605/research/loop-harness-steps/results.md#queued-actions-across-a-kill),
a check confined to one step let a repeat through.

## Interruptions and forgetting

A user interrupt leaves the lease in place so the host can abort an open request, finish a stored
round and commit the turn as interrupted. A stored answer that already ended the turn keeps its
outcome. Stopping the task revokes the lease, so the step can no longer commit.

A forget can finish while a guest or tool runs. Expiry follows a separate
[age check](./loop-records.md#lifetime-of-a-copy). Before sending input and in each write
transaction, the host checks for a completed forget other than expiry since the claim and for loss
of the opening key it read. A step that fails this check stops writing and ends held. The next step
reads the remaining records and
[rebuilds from readable sources](./loop-records.md#lifetime-of-a-copy). A held interruption does not
count as a crash.

## Requests and limits

The host counts each request start in the turn against the task's model call limit, including
compaction and attempts that never returned usage. It calculates [spending](../policy/spending.md)
from reported usage. When a step fails, the host accounts for the usage so far and excludes it from
the turn's later total.

The first crash interruption of a step gets a retry. Repeated interruptions count against the task's
error limit. The conversation cannot fail permanently like a task, so a streak of open or
interrupted requests or guest failures pauses it for the user. Other provider errors do not count
toward that streak. An invalid request has a separate guard. If the next input matches the hash of
the last input the provider refused as invalid, the host stops before sending it again.
