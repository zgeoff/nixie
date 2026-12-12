# The loop harness

- **Status:** agreed
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

nixie gets a third model harness, built beside the Agent SDK harness and the Codex harness. Its
guest makes one model request at a time and keeps nothing, and the host builds every request from
records in the event log. A turn that a crash cuts therefore goes on from its last stored record,
and no tool call whose result is stored runs again. A model profile names the harness `loop`.

The owner reads this page to check the approach. A builder reads it for the build order, then builds
from the page of their part.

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
| [The guest](guest.md) | the frames, the model adapters, the credential path, tool search, the roles and the checker |

## Terms

- The **host** is nixie's server process. The **guest** is the program that runs in a sandbox.
- A **request** is one call of the model API.
- A **round** is the tool calls of one assistant message, each with its result.
- A **step** is a task step, as [tasks](../../../architecture/core/tasks.md#claims-and-leases)
  describes. On this harness a step sends at most one turn request that a model answers, and
  finishes that answer's round. It also sends at most one compaction request. A step that starts
  after a kill sometimes only finishes an open round and sends nothing.
- A **turn** is the steps from the first unread inbox record to the step that writes
  `model.turn_ended`. That step holds an assistant message that calls no tool, a tool result that
  ends the turn, the request limit, or a stop of the task.
- The **transcript** of a thread is its transcript records from the newest opening record on.

## Readiness

The owner has answered every question of the design, and what stays open is a measurement.

- Parts 1 to 6 are built: the records, the step with its recovery and a crash test for each kill
  point, the guest with its 4 adapters and its profile, compaction and images, tool search, and the
  forgets in flight. Of part 7, a release build serves the conversation and task roles on a profile
  with `harness: loop`, and the client shows kept replies and hides transcript records by default.
  The call role and the removal of the 2 older harnesses are still unbuilt in part 7. The loop
  harness refuses the call role until the voice call design
  ([Linear](https://linear.app/zgeoff/issue/GEO-2986)). The test build, the preview and the verify
  build run the conversation and task roles on the loop harness, and the call role on the Agent SDK
  harness. The Compose recipe and the reference Kubernetes manifests keep the Agent SDK harness,
  because the release they pin refuses a loop profile in its config. They switch to the loop harness
  when their pins move ([Linear](https://linear.app/zgeoff/issue/GEO-3053)). A part counts as built
  when its code is merged with its tests against a scripted model.
- This shape ran in [a spike](../../../../research/loop-harness-steps/README.md), with a task step
  for each request and a new guest process for each step. A turn resumed after a kill of the guest
  or the host at each of 11 points, and the design holds a fix for each fault the spike found.
- [A spike](../../../../research/loop-tool-load-cache/README.md) sent one completed load of part 5's
  shapes to the OpenAI API and to each plan login, with one model on each route and effort `low`
  requested. Each route took the shapes. The request after the load read from the cache every token
  that the earlier requests read or wrote on the OpenAI API and the Claude plan, and 3,072 of 3,184
  input tokens on the ChatGPT plan. No spike sent a load with an Anthropic API key.
- In a real sandbox, behind nixie's credential broker, the 4 scripted rows of the
  [imp suite](../../../runbooks/imp-isolation-tests.md#check-the-loop-harness) passed. So did the
  live rows on a Claude plan login, one of them a search and then a request to call the tool it
  loaded, and the live row on a ChatGPT plan through the model gateway's plan route. No live row has
  run on an OpenAI API key or an Anthropic API key, so a profile on either key runs unmeasured.
  Those measurements are in [Linear](https://linear.app/zgeoff/issue/GEO-2979).

Build the parts in this order. Each ships on its own, and a role runs on the harness only from
part 7.

| Part                         | Ships                                                                                                     | Tested against                        |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 1. Records                   | the 5 codecs, `buildInput`, `serializeInput`, the recorder's lease check and hook, the key removal        | records written by the tests          |
| 2. Steps and recovery        | `pickStepState`, `pickTurnEnd`, `settleOpenCall`, the queue's lookup, the restart rule, the request limit | a scripted `LoopGuest`                |
| 3. The guest and its profile | `guests/loop`, the 4 adapters, the import zone, `startLoopGuest`, the profile schema, `harnessRoles`      | a scripted model, then a real sandbox |
| 4. Compaction and images     | compaction, overflow, the `images` record and its notice                                                  | the step of part 2                    |
| 5. Tool search               | the search tool, a result that loads tools, and what each adapter sends for it                            | a live request on each API            |
| 6. Forgets in flight         | the invalidation at every forget's finish, the gate on each write of a step, held endings                 | a scripted `LoopGuest`                |
| 7. Roles and the client      | `conversation` and `task` on a profile, the checker, `isKept`, the notice and the log view's switch       | the crash tests of each kill point    |

Find the parts each page holds in its first lines. Part 6 is in [records](records.md#constraints)
and [steps](steps.md#constraints). Part 7 has no page of its own: the roles and the checker are in
[the guest](guest.md#constraints), `isKept` is in [steps](steps.md#constraints), and the notice and
the log view's switch are in [records](records.md#constraints).

## Constraints

The harness calls the core as it stands, with these 17 changes. Each one's rule is in the part
named.

| Part of the core          | What changes, and why                                                                             | Rule in                           |
| ------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------- |
| the tool call recorder    | a lease check in each transaction and a hook beside each result, so a stale step stores nothing   | [records](records.md#constraints) |
| the `tool_called` record  | it gains `callKey` and `actionHash`, so a step after a kill finds a call and its action           | [records](records.md#contracts)   |
| the tools list            | one function builds it for the `tools/list` handler and the step, so both send the same list      | [records](records.md#constraints) |
| the action queue          | the duplicate check matches every step of the turn, because a turn now spans steps                | [steps](steps.md#constraints)     |
| the session cleanup       | it removes transcript keys where it sends a purge frame today, because no guest holds a file      | [records](records.md#constraints) |
| the ended-task sweep      | it removes the task's transcript keys, so a later forget finds no copy on an ended task           | [records](records.md#constraints) |
| a step error              | it gains `isFinal`, so a request the model API refuses fails a task at once                       | [steps](steps.md#constraints)     |
| the harness record        | it gains `roles`, which the config's load and a task's start check for this harness               | [the guest](guest.md#constraints) |
| the log                   | it exports the chunked key delete of its erasure runner, so one checkpoint covers a transcript    | [records](records.md#constraints) |
| a tool's image room       | it never fills on a thread of this harness, because the host picks each request's images          | [records](records.md#constraints) |
| a forget's cleanup        | it invalidates every live transcript, because a tool can copy a record's text to any thread       | [records](records.md#constraints) |
| a reply in the API        | it gains `isKept`, so the client marks no reply voided that the turn went on from                 | [steps](steps.md#constraints)     |
| the reply void writer     | it writes no void for a reply with `isKept`, so a rebuilt history keeps the reply after a crash   | [steps](steps.md#constraints)     |
| the erasable descriptor   | the 4 transcript kinds with erasable fields join its `unforgettable` list, so no forget names one | [records](records.md#constraints) |
| the client's summary rule | it counts a transcript's opening as an opening, so a summary written after a forget still shows   | [records](records.md#constraints) |
| the log view              | it hides the 5 transcript kinds behind one switch, because each copies text another row shows     | [records](records.md#constraints) |
| the import zones          | one more zone keeps the provider package inside `guests/loop`                                     | [the guest](guest.md#constraints) |

The harness adds no table, no column and no migration, and it changes nothing in the model gateway
or in how nixie counts spend.

## Decisions

- **nixie runs one harness once the swap lands.** Each difference between 2 harnesses costs a branch
  in a feature that should not know which model answers. Until the swap, nixie runs 3.
- **nixie has no workers, and this harness serves none.** A started task with no persona and no
  memory does the job a worker run did, and its start names the skills the task may load.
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
- **The provider package is `@earendil-works/pi-ai`, pinned at 1.8.0, and only `guests/loop` imports
  it.** An import zone enforces that rule. For what the package costs, see
  [the guest](guest.md#constraints).
- **The names stay.** They are `loop`, the 5 `model.` record kinds, `guests/loop`,
  `@heynixie/wire/loop` and the `plan_login` key.
- **The swap removes the `harness` key from a profile.** A config that still holds the key then
  fails to load with an error that says to delete it, because one harness needs no name.
- **The client's rebuild notice shows after a forget and after a failed compaction only.** A new
  transcript for any other reason shows no notice, including the one a task opens after its end
  removed its keys. [Records](records.md#constraints) holds the rule.
- **The log view hides the 5 transcript kinds behind one switch.** The API returns them as before.
  Find the switch's label, and where the client keeps its state, in
  [Records](records.md#constraints).
- **A reply in the published contract gains `isKept`.** The swap removes that field and the client's
  "not sent" marking together, because a harness then never throws a reply away.
- **Deferred tools stay, and the model loads one with a search.** The tool list at the front of a
  request never changes inside a transcript, so a load keeps the prompt cache.
  [The guest](guest.md#constraints) holds the rules.
- **Any forget invalidates every live transcript.** nixie builds no record of which thread read
  which record. [GEO-2988](https://linear.app/zgeoff/issue/GEO-2988)

## Out of scope

- The swap, and the removal of the 2 older harnesses with the machinery only they use. That work is
  in [Linear](https://linear.app/zgeoff/issue/GEO-2978).
- The removal of the session image caps, of `isShown` and `roomLeft` in tool results, and of the
  room a tool description mentions. The 2 older harnesses need them until the swap, and that work is
  in [Linear](https://linear.app/zgeoff/issue/GEO-2985).
- The `call` role, which stays on an older harness for the reason in [steps](steps.md#out-of-scope).
  The swap waits for its design.
- Text that streams to the client while a request runs. The client gets each reply when its message
  is stored, as today.
- A change to the decision point, leases or the restart sweep. The harness calls each as it stands.

## Open questions

- **For a measurement: 3 questions sit in the parts.** [Records](records.md#open-questions) holds
  the one on a signed text block and the cache after an opening.
  [The guest](guest.md#open-questions) holds the ones on an API key in a real sandbox and on a tool
  load with an Anthropic API key. [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
