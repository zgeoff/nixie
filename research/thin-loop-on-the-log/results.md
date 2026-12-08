# Results: a thin model loop on the event log

This report holds every table of the spike. Each claim carries a tag:

- [measured] means this spike ran it and read the output.
- [code] means a reader read it in source and nothing here ran it.
- [guess] means nobody checked it.

## Setup

| Part             | What ran                                                                                |
| ---------------- | --------------------------------------------------------------------------------------- |
| Runtime          | Bun 1.4.3 on Linux x64                                                                  |
| Loop package     | `@earendil-works/pi-agent-core` 1.8.0, `runAgentLoopContinue()`                         |
| Provider package | `@earendil-works/pi-ai` 1.8.0                                                           |
| Transcript       | one table, `spike_log`, in `nixie.db`, read and written through nixie's writer          |
| Guest and host   | 2 processes on one machine, joined by a Unix socket that carries length-prefixed frames |
| Scripted model   | a local server that speaks the Anthropic Messages wire format                           |
| Live models      | `claude-haiku-5-5` on a Claude plan token, and `gpt-6-luna` on a ChatGPT plan login     |

The host owns the transcript, the tools and every decision. The guest holds one model loop and no
storage. At the start of each guest process the host builds the whole model input from records and
sends it. The guest tells the host each thing that happens and waits for the host's answer before it
goes on:

| Frame from the guest | What the host stores before it answers                                      |
| -------------------- | --------------------------------------------------------------------------- |
| `request_starting`   | a `request_started` record                                                  |
| `assistant`          | the whole assistant message, with its call list, usage and signed blocks    |
| `tool_call`          | a `tool_intent` record, then it runs the tool, then a `tool_outcome` record |
| `turn_end`           | a `step_commit` record with the step's number and the last record it read   |
| `steering`           | a `user` record for each message that arrived since the last step, in order |

A step is one model call and its tool calls. After any death, of the guest or of the host, the host
reads the records and does one of 5 things: commits a step whose outcomes are all stored, settles an
open tool round, marks an unanswered request as interrupted, fails the turn, or starts a guest
([`pickTurnState`](build-input.ts)).

The scenario is one turn: a user message asks a question, the model calls `lookup_a`, `lookup_b` and
`lookup_c` together, then `write_note` alone, then answers. `lookup_b` and `write_note` are declared
unsafe to repeat. Each tool's side effect is a request to the process that drives the rows, so the
count of tool runs survives a kill of the host.

## 1. The kill points

Each row killed the guest (G) or the host (H) with `SIGKILL`, once except in K11, at the point its
name gives. `K0` is the turn with no kill. Every row ran on the scripted model and on the loop
package. [measured]

| point      | killed         | tool runs (a/b/c/note) | model requests sent | requests repeated | repeated tokens in/out | effective prompt starts with the prior one | request kind | client saw                                     | log holds                                                                | usage recorded = usage paid                        | outcome                                                                        |
| ---------- | -------------- | ---------------------- | ------------------- | ----------------- | ---------------------- | ------------------------------------------ | ------------ | ---------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------ |
| K0         | nothing        | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | 3 messages, each once                          | 3 requests, 3 answers, 4 intents, 4 outcomes, 3 step commits             | yes                                                | nothing to resume                                                              |
| K1-G       | guest          | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | no text, then a reset                          | 1 request marked interrupted; no partial                                 | yes                                                | resumed, nothing repeated                                                      |
| K1-H       | host           | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | no text, then a reset                          | 1 request marked interrupted; no partial                                 | yes                                                | resumed, nothing repeated                                                      |
| K2-G       | guest          | 1/1/1/1                | 4                   | 1                 | 422/25                 | yes                                        | full         | 12 characters, then a reset                    | 1 request marked interrupted; no partial                                 | no: 428 tokens of 1 request                        | resumed, repeated 1 model request                                              |
| K2-H       | host           | 1/1/1/1                | 4                   | 1                 | 422/25                 | yes                                        | full         | 12 characters, then a reset                    | 1 request marked interrupted; no partial                                 | no: 428 tokens of 1 request                        | resumed, repeated 1 model request                                              |
| K3-G, K3-H |                |                        |                     |                   |                        |                                            |              |                                                |                                                                          |                                                    | no such point: this design stores no partial answer                            |
| K4-G       | guest          | 1/1/1/1                | 4                   | 1                 | 422/25                 | yes                                        | full         | 40 characters, the whole text, then a reset    | 1 request marked interrupted; no partial                                 | no: 447 tokens of 1 request                        | resumed, repeated 1 model request                                              |
| K4-H       | host           | 1/1/1/1                | 4                   | 1                 | 422/25                 | yes                                        | full         | 40 characters, the whole text, then a reset    | 1 request marked interrupted; no partial                                 | no: 447 tokens of 1 request                        | resumed, repeated 1 model request                                              |
| K5-G       | guest          | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | the call list, then intents and outcomes the host wrote with no guest    | yes                                                | resumed, nothing repeated                                                      |
| K5-H       | host           | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | the same                                                                 | yes                                                | resumed, nothing repeated                                                      |
| K6-G       | guest          | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | 3 intents, then 3 outcomes the host wrote after the guest died           | yes                                                | resumed, nothing repeated                                                      |
| K6-H       | host           | 2/1/2/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | 3 intents, 2 outcomes from a second try, 1 outcome that says interrupted | yes                                                | resumed, repeated `lookup_a` and `lookup_c`; `lookup_b` reported interrupted   |
| K7-G       | guest          | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | 3 intents, 3 outcomes                                                    | yes                                                | resumed, nothing repeated                                                      |
| K7-H       | host           | 2/1/2/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | 3 intents, 2 outcomes from a second try, 1 outcome that says interrupted | yes                                                | resumed, repeated `lookup_a` and `lookup_c`; `lookup_b` reported interrupted   |
| K8-G       | guest          | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | 3 intents, 3 outcomes                                                    | yes                                                | resumed, nothing repeated                                                      |
| K8-H       | host           | 2/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | the stored outcome kept, 1 from a second try, 1 that says interrupted    | yes                                                | resumed, repeated `lookup_a`; `lookup_b` reported interrupted                  |
| K9-G       | guest          | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | 3 step commits                                                           | yes                                                | resumed, nothing repeated                                                      |
| K9-H       | host           | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | full         | each message once                              | 3 step commits                                                           | yes                                                | resumed, nothing repeated                                                      |
| K10-G      |                |                        |                     |                   |                        |                                            |              |                                                |                                                                          |                                                    | no such point: the host holds the retry delay, and no guest is alive during it |
| K10-H      | host           | 1/1/1/1                | 4                   | 1                 | 422/25                 | yes                                        | full         | no text, then a reset                          | 1 failed request with the time to retry at                               | no: the scripted server counts the refused request | resumed, repeated 1 model request                                              |
| K11-G      | guest, 5 times | 0/0/0/0                | 5                   | 4                 | 1688/24                | yes                                        | full         | 12 characters and a reset, 5 times; no message | 5 requests marked interrupted, 1 turn failure                            | no: 2,140 tokens of 5 requests                     | failed `restart_limit`                                                         |
| K11-H      | host, 5 times  | 0/0/0/0                | 5                   | 4                 | 1688/24                | yes                                        | full         | 12 characters and a reset, 5 times; no message | 5 requests marked interrupted, 1 turn failure                            | no: 2,140 tokens of 5 requests                     | failed `restart_limit`                                                         |

Read the rows this way:

- **A kill of the guest repeats no tool.** The tools run on the host, so the death of the guest
  interrupts none of them. In K5-G to K8-G the host finished the round with no guest, committed the
  step and started a new guest for the next model call. [measured]
- **A kill of the host repeats a tool only when its intent is stored and its outcome is not.** A
  safe tool then runs again. An unsafe tool does not, and the model reads "This call was interrupted
  and nobody knows whether it finished." In K6-H and K7-H `lookup_b` had in fact finished, so the
  model was told less than the truth. [measured]
- **In K8-H the stored outcome was `lookup_c`'s.** The host writes the 3 outcomes one at a time in
  the order the tools finish, and the kill came after the first. [measured]
- **A model request cut before its answer is committed is sent again in full**, K2 and K4 alike. In
  K4 the provider had finished the answer and the client had seen all of its text. The repeat cost
  422 input tokens and 25 output tokens on the scripted model. [measured]
- **The log knows which request has no usage.** Each request writes `request_started` before it
  leaves, and recovery writes `request_interrupted` beside it. The tokens of that request are paid
  and not recorded. [measured]
- **K10-H kept the retry delay across the kill.** The failed request stored the time to retry at,
  and the request after the restart left 1,559 ms after the first, against a delay of 1,500 ms.
  [measured] The scripted server counted 422 input tokens for the refused request, and a real
  provider charges nothing for an overload answer. [guess]
- **K11 stopped at 5.** The host counts requests marked interrupted since the last step commit and
  fails the turn at 5, so the sixth kill never happened. The limit is the spike's own. [measured]
- **Every request started with the one before it**, and each sent the system prompt and the tools in
  full. The scripted rows passed no session ID, so the provider package sent no continuation.
  [measured]

2 invariants held on every request of all 39 scripted rows: no request carried a tool call without
its result, and the text "No result provided" appeared in none. [measured]

## 2. The commits inside a step, and the step commit

These rows kill on each side of the step commit. `B1` is after the last outcome is stored and before
the step commit. `K9` is after the step commit and before the next step starts. [measured]

| row                 | killed | tool runs | requests | step commits agree with the outcomes | outcome                                                       |
| ------------------- | ------ | --------- | -------- | ------------------------------------ | ------------------------------------------------------------- |
| B1, step 1, guest   | guest  | 1/1/1/1   | 3        | yes                                  | resumed, nothing repeated                                     |
| B1, step 1, host    | host   | 1/1/1/1   | 3        | yes                                  | resumed, nothing repeated                                     |
| B1, last step, host | host   | 1/1/1/1   | 3        | yes                                  | resumed, nothing repeated; the answer was not requested again |
| K9, step 1, host    | host   | 1/1/1/1   | 3        | yes                                  | resumed, nothing repeated                                     |
| K9, last step, host | host   | 1/1/1/1   | 3        | yes                                  | the turn was already done                                     |

"Agree" means that each step commit's read cursor is at or past every outcome of its step, that each
outcome was stored before its step commit, and that no 2 step commits share a key. The step key is
the record number of the step's assistant message, so a second commit of one step writes nothing.
The check passed on all 39 rows. [measured]

## 3. The input builder

[`check-builder.ts`](check-builder.ts) builds the input from one log and compares bytes. [measured]

| Check                                                          | Result                                                           |
| -------------------------------------------------------------- | ---------------------------------------------------------------- |
| The same log, built in 2 processes                             | equal SHA-256, 4,028 bytes                                       |
| One more turn                                                  | the 4,028 bytes are the start of the 4,689 bytes                 |
| The first user message erased, built in 2 processes            | equal SHA-256                                                    |
| The erased build against the build before the erasure          | the first 1,099 of 4,689 bytes are shared, up to the erased text |
| One more turn after the erasure                                | the erased build is the start of the longer one                  |
| The 3 request bodies of the unkilled turn against 6 other rows | equal SHA-256, request for request                               |

The 6 other rows of the last check are a new guest process for each step, a host killed at K5, at B1
and at K9, and the spike's own loop in 1 process and in 3. The request bodies are the bytes the
provider package put on the wire. So the model received the same bytes whether 1 process ran the
turn, 3 did, or the host died in the middle. [measured]

The builder takes every value from a record: the text, the call IDs, and each timestamp. It reads no
clock and makes no ID. An erased record keeps its place and its text becomes `[erased]`, so the
bytes change once at that point. [measured] The cache then misses once from that point. [guess]

### Block IDs

The builder wraps text it renders for the summary request in a block whose ID is the first 24 hex
digits of an HMAC-SHA-256 of the record's number, keyed with a secret the host keeps
([`renderBlock`](build-input.ts)). [measured]

| Check                                                                                                                         | Result                                      |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| The same record rendered twice                                                                                                | the same ID                                 |
| 5 records                                                                                                                     | 5 different IDs                             |
| A block whose text holds 19 closing markers: each earlier block's ID, each record number, and 2 unkeyed hashes of each number | the block's own closing marker appears once |

Text written before a block cannot work out the block's ID without the key. The IDs of earlier
blocks are in the prompt, and they tell a reader nothing about a later one. [code] Keep the key out
of every prompt and every tool.

## 4. The spike's own loop

[`run-guest-own-loop.ts`](run-guest-own-loop.ts) is the same guest with no loop package: 1 loop of
about 60 lines over the provider package. It speaks the same frames. [measured]

| row                          | killed  | tool runs | requests | repeated | outcome                                                       |
| ---------------------------- | ------- | --------- | -------- | -------- | ------------------------------------------------------------- |
| unkilled, 1 process          | nothing | 1/1/1/1   | 3        | 0        | the same request bytes as the loop package                    |
| unkilled, a process per step | nothing | 1/1/1/1   | 3        | 0        | the same request bytes as the loop package                    |
| K2                           | guest   | 1/1/1/1   | 4        | 1        | resumed, repeated 1 model request                             |
| K4                           | guest   | 1/1/1/1   | 4        | 1        | resumed, repeated 1 model request                             |
| K8                           | host    | 2/1/1/1   | 3        | 0        | resumed, repeated `lookup_a`; `lookup_b` reported interrupted |
| K9                           | host    | 1/1/1/1   | 3        | 0        | resumed, nothing repeated                                     |
| interrupting message         | nothing | 1/1/1/1   | 4        | 1        | the cut answer dropped, the new message answered              |

The loop package did not get in the way of a row. It did these things that a design has to know:

- It adds a system message that declares the tools when the transcript's declared tools differ from
  the tools the guest passes, and stamps it with the wall clock. The summary request got one until
  the guest passed no tools for it. A host that writes the declaration itself, once, gets none.
  [measured]
- It stamps each tool result message with the wall clock in the guest's memory. The stamp does not
  reach the Anthropic or the Codex wire. [measured]
- It never runs a tool call that is already in the history, so it cannot resume an open round. The
  host settles the round before a guest starts. [code]
- It ends on a failed or an aborted answer and retries nothing. The host holds the retry delay and
  the count. [measured]

## 5. A new process for each step

In these rows the guest exits after each step, so the turn uses 3 guest processes. [measured]

| row                    | killed  | tool runs | requests | repeated | outcome                                                       |
| ---------------------- | ------- | --------- | -------- | -------- | ------------------------------------------------------------- |
| a process per step     | nothing | 1/1/1/1   | 3        | 0        | the same request bytes as 1 process                           |
| a process per step, K8 | host    | 2/1/1/1   | 3        | 0        | resumed, repeated `lookup_a`; `lookup_b` reported interrupted |

## 6. Write transactions

The host wrote 19 records for the scenario's turn and 50 for a turn of 10 model calls with 1 tool
call after each of the first 9. Those are the system prompt, the user message, and per step a
request, an answer, an intent, an outcome and a step commit. [measured]

| Turn                         | Records written | Time in those writes | All transactions, reads too | Time in all |
| ---------------------------- | --------------- | -------------------- | --------------------------- | ----------- |
| 3 model calls, 4 tool calls  | 19              | 117 ms               | 46                          | 140 ms      |
| 10 model calls, 9 tool calls | 50              | 219 ms               | 122                         | 265 ms      |

A write took 6.2 ms on average in the shorter turn and 4.4 ms in the longer one, in a temporary
folder of the test machine. The spike reads the whole table before most decisions, which a design
would not. The 10 scripted model calls left for the server about 40 ms apart, writes included.
[measured]

## 7. Messages that arrive mid-turn

The host stores a message that arrives while an answer streams at once, as a pending record. The
message becomes a `user` record, and takes its place in the transcript, only when a step boundary
delivers it. [measured]

| row                     | What happened                                                                                                                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| a live message          | stored during request 1, delivered after the 3 tool results, and request 2 held it last; 3 requests, each starting with the one before                                                                                                                             |
| an interrupting message | the host told the guest to abort; the guest's answer came back as aborted after 6 characters; the client got a reset; the host stored `request_aborted` with the request's usage and started a new guest whose input ended with the new message; 4 requests in all |

The aborted request's usage held its input tokens and not the 5 output tokens streamed before the
cut. [measured]

## 8. Compaction and overflow

The scripted server refused the first request of a second turn with "prompt is too long". [measured]

| row            | Requests | What happened                                                                                                                                                                                                                  |
| -------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| overflow once  | 8        | the host stored the failure, sent 1 summary request with the first turn rendered in blocks and no tools, stored a compaction record, and sent the request again with the summary in place of the first turn; the turn finished |
| overflow twice | 6        | the request after the compaction overflowed too, and the turn failed with `overflow_after_compaction`                                                                                                                          |

The compaction record holds the cut and the summary. The builder leaves out every record up to the
cut and puts the summary first, so the bytes change once at the compaction. [measured]

## 9. Live models

30 requests reached a live model: 15 on Claude and 15 on the ChatGPT plan. 2 more attempts never
left the machine. Each row is one sample, except the ChatGPT plan's kill row. The prompt was the
scenario's system prompt and about 19,500 characters of filler, so the cache had something to hold.
[measured]

### Claude, `claude-haiku-5-5`

| row                                                 | request | process             | request kind                                      | input | cache read | cache write |
| --------------------------------------------------- | ------- | ------------------- | ------------------------------------------------- | ----- | ---------- | ----------- |
| 1 process                                           | 1       | first               | not captured                                      | 4     | 0          | 8,043       |
|                                                     | 2       | same                | not captured                                      | 2     | 8,043      | 284         |
|                                                     | 3       | same                | not captured                                      | 2     | 8,327      | 106         |
| a process per step, same prompt, minutes later      | 1       | new                 | full, thread create                               | 4     | 8,043      | 0           |
|                                                     | 2       | new                 | full, thread create                               | 2     | 8,327      | 0           |
|                                                     | 3       | new                 | full, thread create                               | 2     | 8,327      | 107         |
| 1 process, continuation off, new prompt             | 1       | first               | full, no thread                                   | 4     | 671        | 7,372       |
|                                                     | 2       | same                | full, no thread                                   | 2     | 8,043      | 284         |
|                                                     | 3       | same                | full, no thread                                   | 2     | 8,327      | 87          |
| host killed at K9, new prompt                       | 1       | first               | full, thread create                               | 4     | 671        | 7,372       |
|                                                     | 2       | new, after the kill | full, thread create                               | 2     | 8,043      | 284         |
|                                                     | 3       | same as request 2   | continuation: 2 new messages, no system, no tools | 2     | 8,327      | 83          |
| reasoning asked for, a process per step, new prompt | 1       | new                 | full, thread create                               | 4     | 671        | 7,372       |
|                                                     | 2       | new                 | full, thread create                               | 2     | 8,043      | 414         |
|                                                     | 3       | new                 | full, thread create                               | 2     | 8,457      | 87          |

- **The cache held in every row.** Each request after the first read everything the request before
  it had sent, in 1 process, in a new process per step, with the continuation off, and after a kill
  of the host. [measured]
- **A new process never sends a continuation.** The provider package keeps what a continuation needs
  in the memory of the process. A new process sent a full request that creates a thread, and it read
  the same cache. Only request 3 of the kill row, the second request of one process, was a
  continuation. [measured]
- **The signed block came back accepted.** In the last row the first answer held 1 reasoning block
  with a signature of 1,360 characters and 3 tool calls. The host stored it as JSON. A new process
  sent it back in request 2, and the model answered. The answer held no text beside the calls, so
  the row covers reasoning and calls and not text. [measured]
- **In the second row, request 2 read 8,327 tokens and wrote none**, though its tool call IDs differ
  from the first row's. This spike has no explanation. [measured]
- **The first row's request kinds are missing.** The spike read them from a hook that the provider
  package calls before it adds the thread field. The later rows read the request body at `fetch`.
  [measured]

On the plan token the provider package sent these beside the prompt: a first system block that reads
"You are Claude Code, Anthropic's official CLI for Claude.", then the spike's prompt as a second
block; the 4 tools under their own names and a fifth named `__pi_deferred_placeholder__`; and an
empty system message with the effort setting after each user turn. [measured]

### ChatGPT plan, `gpt-6-luna`, through the model gateway's plan route

| row                                | request | process             | input      | cache read |
| ---------------------------------- | ------- | ------------------- | ---------- | ---------- |
| 1 process                          | 1       | first               | 3,870      | 0          |
|                                    | 2       | same                | 291        | 3,712      |
|                                    | 3       | same                | 216        | 3,840      |
| a process per step, same prompt    | 1       | new                 | 3,870      | 0          |
|                                    | 2       | new                 | 291        | 3,712      |
|                                    | 3       | new                 | 216        | 3,840      |
| host killed at K9, sample 1        | 1       | first               | 3,870      | 0          |
|                                    | 2       | new, after the kill | 4,003      | 0          |
|                                    | 3       | same as request 2   | 216        | 3,840      |
| host killed at K9, samples 2 and 3 | 1       | first               | 3,870      | 0          |
|                                    | 2       | new, after the kill | 291        | 3,712      |
|                                    | 3       | same as request 2   | 216 or 217 | 3,840      |

- **Every request was full**, with the session ID as `prompt_cache_key`, `store: false` and no
  earlier response ID. [measured]
- **The cache held across a new process per step.** [measured]
- **After the kill, the cache missed once in 3 samples.** The request after the restart read nothing
  in sample 1 and 3,712 tokens in samples 2 and 3. The spike's file for sample 1 was overwritten by
  sample 3, and its numbers come from the command's output. [measured] The provider's cache is best
  effort, which would explain one miss. [guess]
- **The first request never read the cache**, even on a prompt that another row had sent a minute
  before. [measured]

The plan login worked behind a stand-in token, with 3 changes in the guest
([`run-guest.ts`](run-guest.ts)). [measured]

- The provider refuses a key passed as an option, with "Provider is not configured". The guest gives
  it a credential store that holds a stand-in shaped as a JWT with an account ID.
- The Codex adapter builds its own URL and compresses the body with zstd. The gateway answered "the
  model gateway needs a JSON body that names its model". The guest's `fetch` sends the body
  uncompressed to the plan route.
- The same `fetch` puts the route key in `Authorization` and drops the stand-in's account header.
  The gateway adds the plan's token.

## 10. The questions of the Linear issue

The [thin-loop issue](https://linear.app/zgeoff/issue/GEO-2968) asks 4 things of the spike.

**Who resumes an unfinished tool round?** The host, before any guest starts. It reads the call list
and gives every call an outcome: a call with no intent runs, a call with an intent and no outcome
runs again only when its tool is safe to repeat, and the model is told that an unsafe one was
interrupted. Then the host commits the step. Rows K5 to K8 show it with none, some and all of the
intents stored. The builder refuses to build an input for a round with a call that has no outcome.
[measured]

**When do the call list, each intent and each outcome become durable?** In 4 commits inside a step,
each before the guest gets its answer: the call list when the stream ends, a tool's intent before
its side effect starts, its outcome when the side effect returns, and the step commit after the last
outcome. The host writes a fifth record, the request's start, before the request leaves. Rows K4 to
K9 and B1 kill between each pair. [measured]

**How does a block ID stay unguessable and still render the same?** Make it a keyed hash of the
record's number, with a key that stays on the host. [Block IDs](#block-ids) has the checks.

**Does the loop sit on the loop package or on nixie's own loop?** Either works. Both passed the same
rows and sent the same bytes, and the spike's own loop is about 60 lines.
[The spike's own loop](#4-the-spikes-own-loop) lists what the loop package does that a design has to
work round. For these rows the loop package did nothing that the own loop lacks. [measured]

## Verdict

The design held on every row. A turn cut at any of the points resumed from records alone. It
repeated a model request only when the cut came before the answer was committed. It repeated a tool
only when the host died between the tool's intent and its outcome and the tool is safe to repeat.
The model input was the same bytes however many processes built it.

A design still has to settle these, and the
[thin-loop issue](https://linear.app/zgeoff/issue/GEO-2968) holds them:

- A cut request's tokens are paid and not recorded. The log knows which request it was.
- An unsafe tool that finished just before the host died is reported as interrupted.
- A client sees partial text and then a reset, because the log holds no partial.
- The cache after an erasure and after a compaction was not measured live.

## Untested

- No sandbox ran. The guest and the host were 2 processes on one machine.
- No kill row called a live model, and no live row cut a stream.
- The transcript is a table of the spike's own in `nixie.db`. No event kind of nixie's log was
  written, no field was encrypted, and an erasure overwrote the record's body.
- Nobody tested a power loss.
- Each live row is one sample, except the ChatGPT plan kill row, which has 3.
- No row sent 2 tool calls with one provider ID. The call key uses the call's place in its message,
  so it does not depend on the ID. [code]
- The compaction cuts at the last step commit and summarises in one request. No row compacted during
  a tool round.
- No row started 2 hosts on one folder. nixie's writer takes a lock on the folder. [code]
- The restart limit counts cut requests since the last step commit. No row mixed cut requests with
  failed ones.
- nixie's policy decisions, actions and leases were not part of any row.
- No row sent an image.
- No live row ran a new process per step with the continuation off. The continuation was off only in
  1 process, and a new process sends no continuation in any case.
- No live answer held text beside its tool calls, so no signed text block made the round trip.
- A typecheck of the spike's folder reports 4 errors, all in product files that need a global
  declaration the spike's `tsconfig.json` leaves out. The spike's own files report none.
