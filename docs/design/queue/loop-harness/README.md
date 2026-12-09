# The loop harness

- **Status:** draft
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

nixie gets a third model harness, built beside the Agent SDK harness and the Codex harness. Its
guest makes one model request at a time and keeps nothing, and the host builds every request from
records in the event log. A turn that a crash cuts therefore goes on from its last stored record,
and no tool call whose result is stored runs again. `loop` is the working name of the harness in
these docs, until the owner names it.

The owner reads this page to check the approach and to find each open question. A builder reads it
for the build order, then builds from the page of their part.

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

| Doc                   | Holds                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------- |
| [Records](records.md) | the transcript records, what each copies, the input builder, images, and what a forget does |
| [Steps](steps.md)     | what one task step does, what the host does after a kill, the limits, spend, and compaction |
| [The guest](guest.md) | the frames, the model adapters, the credential path, the roles, and the checker             |

## Terms

- The **host** is nixie's server process. The **guest** is the program that runs in a sandbox.
- A **request** is one call of the model API.
- A **round** is the tool calls of one assistant message, each with its result.
- A **step** is a task step, as [tasks](../../../architecture/core/tasks.md#claims-and-leases)
  describes. On this harness a step sends at most one turn request that a model answers, and
  finishes that answer's round. Before that request it sends at most one compaction request. A step
  that starts after a kill sometimes only finishes an open round and sends nothing.
- A **turn** is the steps from the first unread inbox record to the step that writes
  `model.turn_ended`. That step holds an assistant message that calls no tool, a tool result that
  ends the turn, the request limit, or a stop of the task.
- The **transcript** of a thread is its transcript records from the newest opening record on.

## Readiness

The owner still has to answer the open questions, and a builder can start on the records.

- This shape ran in [a spike](../../../../research/loop-harness-steps/README.md), with a task step
  for each request and a new guest process for each step. A turn resumed after a kill of the guest
  or the host at each of 11 points, and the design holds a fix for each fault the spike found.
- A builder has read each part cold once, and the design holds an answer to each contract question
  they asked. No builder has read the answers.
- Nothing has run in a real sandbox, behind nixie's credential broker or on a ChatGPT plan. Those
  measurements are in [Linear](https://linear.app/zgeoff/issue/GEO-2979), and the harness serves no
  role in a release build until they pass.

Build the parts in this order. Each ships on its own, and no role uses the harness before the last.

| Part                         | Ships                                                                                                     | Tested against                        |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 1. Records                   | the 5 codecs, `buildInput`, `serializeInput`, the recorder's lease check and hook, the key removal        | records written by the tests          |
| 2. Steps and recovery        | `pickStepState`, `pickTurnEnd`, `settleOpenCall`, the queue's lookup, the restart rule, the request limit | a scripted `LoopGuest`                |
| 3. The guest and its profile | `guests/loop`, the frames, the 4 adapters, `startLoopGuest`, the profile schema, `harnessRoles`           | a scripted model, then a real sandbox |
| 4. Compaction and images     | compaction, overflow, the `images` record and its notice                                                  | the step of part 2                    |
| 5. Roles                     | `conversation` and `task` on a profile, then the checker                                                  | the crash tests of each kill point    |

## Constraints

The harness calls the core as it stands, with these 10 changes. Each one's rule is in the part
named.

| Part of the core         | What changes, and why                                                                           | Rule in                           |
| ------------------------ | ----------------------------------------------------------------------------------------------- | --------------------------------- |
| the tool call recorder   | a lease check in each transaction and a hook beside each result, so a stale step stores nothing | [records](records.md#constraints) |
| the `tool_called` record | it gains `callKey` and `actionHash`, so a step after a kill finds a call and its action         | [records](records.md#contracts)   |
| the tools list           | one function builds it for the `tools/list` handler and the step, so both send the same list    | [records](records.md#constraints) |
| the action queue         | the duplicate check matches every step of the turn, because a turn now spans steps              | [steps](steps.md#constraints)     |
| the session cleanup      | it removes transcript keys where it sends a purge frame today, because no guest holds a file    | [records](records.md#constraints) |
| the ended-task sweep     | it removes the task's transcript keys, so a later forget finds no copy on an ended task         | [records](records.md#constraints) |
| a step error             | it gains `isFinal`, so a request the model API refuses fails a task at once                     | [steps](steps.md#constraints)     |
| the harness record       | it gains `roles`, which the config's load and a task's start check for this harness             | [the guest](guest.md#constraints) |
| the log                  | it exports the chunked key delete of its erasure runner, so one checkpoint covers a transcript  | [records](records.md#constraints) |
| a tool's image room      | it never fills on a thread of this harness, because the host picks each request's images        | [records](records.md#constraints) |

The harness adds no table, no column and no migration, and it changes nothing in the model gateway
or in how nixie counts spend.

## Decisions

- **nixie runs one harness.** Each difference between 2 harnesses costs a branch in a feature that
  should not know which model answers. nixie runs 3 harnesses until the swap, and the swap waits for
  the [removal of workers](https://linear.app/zgeoff/issue/GEO-2980).
- **nixie removes workers, and this harness serves none.** A started task with no persona and no
  memory does a worker's job, once a task's start names the skills the task may load.
  [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- **The harness is a thin loop, and the event log is its only transcript.** A lease, a forget and a
  restore then each reach one store.
  [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- **The host keeps the transcript and decides when to ask again, and the guest only talks to the
  provider.** The guest then has nothing to lose in a crash, and the host needs no copy of what the
  guest holds. [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- **The harness is built beside the 2 that exist, and a later change swaps it in.** That is the
  quickest way to a working harness, because nothing built today has to keep working on it.
- **The harness reads no session of an older harness.** A thread that moves to it opens a new
  transcript from the log, as a rebuilt session does today.
- **A cut turn resumes, and a tool call whose result is stored never runs again.** A stored result
  is the proof that a call finished. A call that finished with no stored result reads to the model
  as outcome unknown.
- **Both plan logins reach their provider through the provider package.** The guest holds a
  stand-in, and the real login stays with the credential broker or the model gateway.

## Out of scope

- The swap, and the removal of the 2 older harnesses with the machinery only they use. That work is
  in [Linear](https://linear.app/zgeoff/issue/GEO-2978).
- The removal of the session image caps, of `isShown` and `roomLeft` in tool results, and of the
  room a tool description mentions. The 2 older harnesses need them until the swap, and that work is
  in [Linear](https://linear.app/zgeoff/issue/GEO-2985).
- Workers. A worker stays on an older harness until nixie removes workers, in
  [Linear](https://linear.app/zgeoff/issue/GEO-2980), and the swap waits for that removal.
- The `call` role, which stays on an older harness for the reason in [steps](steps.md#out-of-scope).
  The swap waits for its design.
- Text that streams to the client while a request runs. The client gets each reply when its message
  is stored, as today.
- A change to the decision point, leases or the restart sweep. The harness calls each as it stands.

## Open questions

- **For the owner: what are the public names?** They are the harness ID, the 5 new record kinds, the
  2 packages and the `plan_login` config key. Until then the code uses `loop`, the kinds in
  [records](records.md#contracts), `guests/loop` and `@heynixie/wire/loop`. The lean is to keep
  `loop` and the `model.` prefix, because a profile then reads `harness: loop` and every transcript
  record sorts beside the other model records. [GEO-2978](https://linear.app/zgeoff/issue/GEO-2978)
- **For the owner: 6 more questions sit in the parts.** [Records](records.md#open-questions) holds
  whether the client keeps its rebuild notice and whether the new kinds show in the log view.
  [Steps](steps.md#open-questions) holds the questions on `isKept` in the published contract and on
  deferred tools. [The guest](guest.md#open-questions) holds the ones on an import zone for the
  provider package and on approving the package as a dependency. Each has a lean.
