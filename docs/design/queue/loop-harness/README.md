# The loop harness

- **Status:** draft
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

nixie gets a third model harness, built beside the Agent SDK harness and the Codex harness. Its
guest makes one model request at a time and keeps nothing, and the host builds every request from
records in the event log. A turn that a crash cuts therefore goes on from its last stored record,
and no tool call that finished runs again. `loop` is the working name of the harness in these docs,
until the owner names it.

## Shape

```mermaid
flowchart LR
  inbox[inbox records] --> step[task step on the host]
  step -->|"transcript records"| log[(event log)]
  log -->|"build the input"| step
  step -->|"request frame"| guest[guest in a sandbox]
  guest -->|"model request"| broker[credential broker]
  broker --> api[model API or model gateway]
  guest -->|"answer frame"| step
  step -->|"each tool call"| tools[tool call steps and policy]
  tools --> log
```

| Doc                   | Holds                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| [Records](records.md) | the transcript records, the input builder, block IDs, and what a forget and an expiry do       |
| [Steps](steps.md)     | what one task step does, what the host does after a kill, the restart rule, and compaction     |
| [The guest](guest.md) | the frames, the model adapters, the credential path, how a profile picks the harness, the zone |

## Terms

- A **request** is one call of the model API.
- A **round** is the tool calls of one assistant message, each with its result.
- A **step** is a task step, as [tasks](../../../architecture/core/tasks.md#steps) describes. On
  this harness a step is one answered request and its round.
- A **turn** is the steps from the first unread inbox record to the first assistant message that
  calls no tool.
- The **transcript** of a thread is its transcript records from the newest opening record on.

## Decisions

- **nixie runs one harness.** Each difference between 2 harnesses costs a branch in a feature that
  should not know which model answers.
  [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- **The harness is a thin loop, and the event log is its only transcript.** The other option, a
  durable agent library with a file of its own, left a second store that a lease, a forget and a
  restore each had to reach.
  [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- **The harness is built beside the 2 that exist, and a later change swaps it in.** That is the
  quickest way to a working harness, because nothing built today has to keep working on it.
- **The harness reads no session of an older harness.** A thread that moves to it opens a new
  transcript from the log, as a rebuilt session does today.
- **A cut turn resumes, and a finished tool call never runs again.** A stored result is the proof
  that a call finished.
- **A plan login reaches its provider through the provider package.** The guest holds a stand-in,
  and the real login stays with the credential broker or the model gateway.

## Out of scope

- The swap, and the removal of the 2 older harnesses with the machinery only they use. That work is
  in [Linear](https://linear.app/zgeoff/issue/GEO-2978).
- The `checker` and `call` roles. The harness serves the conversation, tasks and workers first.
- Text that streams to the client while a request runs. The client gets each reply when its message
  is stored, as today.
- A change to the action queue, the decision point, leases, the restart sweep or the erasure runner.
  The harness calls each as it stands. 4 parts of the core gain one rule each for this harness: the
  session cleanup and the expiry sweep in [records](records.md#constraints), and the tool call steps
  and the API's view of a reply in [steps](steps.md#constraints).

## Open questions

- **For the owner: what are the public names?** They are the harness ID, the 4 record kinds and the
  2 packages. Until then the code uses `loop`, the kinds in [records](records.md#contracts),
  `guests/loop` and `@heynixie/wire/loop`. The lean is to keep `loop` and the `model.` prefix,
  because a profile then reads `harness: loop` and every transcript record sorts beside the other
  model records. [GEO-2978](https://linear.app/zgeoff/issue/GEO-2978)
