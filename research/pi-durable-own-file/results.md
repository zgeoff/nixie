# Results: pi-durable with a file of its own, copied into the event log

Each claim carries its source. `[measured]` means a command in this folder printed it. `[code]`
means it is read from the library's or nixie's source. `[guess]` means neither.

## Versions and setup

| Part                         | Version or value                                         |
| ---------------------------- | -------------------------------------------------------- |
| `@earendil-works/pi-durable` | 1.8.0, and 1.7.0 for the upgrade rows                    |
| `@earendil-works/pi-ai`      | 1.8.0                                                    |
| Bun                          | 1.4.3                                                    |
| Scripted model               | a local server that speaks the Anthropic Messages stream |
| Live models                  | `claude-haiku-5-5`, and `gpt-6-luna` on a ChatGPT plan   |

The guest process (`run-guest.ts`) runs the harness and the model loop. The host process
(`run-host.ts`) keeps the library's store in `pi.db`, a SQLite file of its own, and nixie's event
log in `nixie.db` behind the writer that `startWriter` returns. The guest reaches the store and the
tools over a Unix socket. After each of the library's commits, the host copies each new entry into
the log as a `pi_entry` record. Each copy is one write transaction that first checks the entry's ID
in a table beside the log, so a copy that happens twice writes one record.

The scenario is one turn. The model calls `lookup_a`, `lookup_b` and `lookup_c` in parallel, then
`write_note` alone, then answers in text: 3 model calls and 4 tool calls. The host counts each tool
call it runs. `lookup_a` and `lookup_c` declare `replay: 'safe'`, and `lookup_b` and `write_note`
declare `replay: 'unsafe'`.

## Kill points

Each row killed the guest (G) or the host (H) with `SIGKILL` at the point its name gives, once
except in K11. A kill of the host takes its guest with it. `K0` is the turn with no kill. Every row
is `[measured]` against the scripted model, and the 2 rows of each point came out equal. The
[thin-loop spike](../thin-loop-on-the-log/results.md#1-the-kill-points) has the same rows and the
same columns.

In both spikes, each of these kills waits for the state its name gives, never for a length of time:

- K2 and K11 kill once the scripted model has sent the third text piece of the first answer, and
  before any partial answer is stored.
- K3 kills only once the store holds a partial answer.
- K6 kills once all 3 lookups have started and none has returned.
- K8 kills once the result of `lookup_a` is stored, while `lookup_b` and `lookup_c` are still
  running. "1 of 3 stored" means that state.
- K10 kills while a failed request's retry time is still ahead.

This spike reads the store again once the killed process is gone, and marks the row invalid when the
state has moved: a partial stored in K2 or K11, a result other than `lookup_a`'s in K8, or a task
that left its retry delay in K10. No row here is invalid.

These columns mean the same in both spikes:

- **Requests repeated** counts each request sent for an answer that an earlier request had already
  asked for.
- **Repeated tokens in/out** adds the input and the output tokens of every request that was sent and
  whose answer was not used. A request that the scripted model refused counts 0.
- **Effective prompt starts with the prior one** compares every request with the one before it: the
  same system prompt and tools, and the earlier messages as the first messages of the later request.
  A continuation sends only its new messages and names the answer it follows. The check finds the
  request that got that answer and builds the continuation's effective prompt from it. A
  continuation that names no finished answer counts as not starting with the prior one.
- **Request kind** counts the full requests and the continuations.
- **Client saw** is what a client received from the start of the turn through recovery: the
  characters of each answer in flight that a kill or an error took away, and the count of finished
  assistant messages.
- **Usage recorded = usage paid** compares the input and output tokens in the stored records with
  the tokens the scripted model sent.

Each spike's token counts are its own. The 2 scripted models count tokens differently and the 2
prompts differ in length, so compare what a row repeats across the spikes, and never the size of a
token count.

| point | killed   | tool runs (a/b/c/note) | model requests sent | requests repeated | repeated tokens in/out | effective prompt starts with the prior one | request kind           | client saw                                              | log holds                                                                                                                                | usage recorded = usage paid       | outcome                              |
| ----- | -------- | ---------------------- | ------------------- | ----------------- | ---------------------- | ------------------------------------------ | ---------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------ |
| K0    | nothing  | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | 1 full, 2 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ                 | recorded 300/38, paid 300/38: yes | resumed, nothing repeated            |
| K1-G  | guest x1 | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | 1 full, 2 continuation | 0 chars then a reset (interrupted); 3 messages          | user system answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ                 | recorded 300/38, paid 300/38: yes | resumed, nothing repeated            |
| K1-H  | host x1  | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | 1 full, 2 continuation | 0 chars then a reset (interrupted); 3 messages          | user system answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ                 | recorded 300/38, paid 300/38: yes | resumed, nothing repeated            |
| K2-G  | guest x1 | 1/1/1/1                | 4                   | 1                 | 100/3                  | yes                                        | 2 full, 2 continuation | 6 chars then a reset (interrupted); 3 messages          | user system answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ                 | recorded 300/38, paid 400/41: no  | resumed, repeated 1 model request    |
| K2-H  | host x1  | 1/1/1/1                | 4                   | 1                 | 100/3                  | yes                                        | 2 full, 2 continuation | 6 chars then a reset (interrupted); 3 messages          | user system answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ                 | recorded 300/38, paid 400/41: no  | resumed, repeated 1 model request    |
| K3-G  | guest x1 | 1/1/1/1                | 4                   | 1                 | 100/7                  | yes                                        | 2 full, 2 continuation | 31 chars then a reset (interrupted); 3 messages         | user system answer(aborted) answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ | recorded 400/39, paid 400/45: no  | resumed, repeated 1 model request    |
| K3-H  | host x1  | 1/1/1/1                | 4                   | 1                 | 100/7                  | yes                                        | 2 full, 2 continuation | 31 chars then a reset (interrupted); 3 messages         | user system answer(aborted) answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ | recorded 400/39, paid 400/45: no  | resumed, repeated 1 model request    |
| K4-G  | guest x1 | 1/1/1/1                | 4                   | 1                 | 100/23                 | yes                                        | 2 full, 2 continuation | 82 chars then a reset (interrupted); 3 messages         | user system answer(aborted) answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ | recorded 400/39, paid 400/61: no  | resumed, repeated 1 model request    |
| K4-H  | host x1  | 1/1/1/1                | 4                   | 1                 | 100/23                 | yes                                        | 2 full, 2 continuation | 82 chars then a reset (interrupted); 3 messages         | user system answer(aborted) answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ | recorded 400/39, paid 400/61: no  | resumed, repeated 1 model request    |
| K5-G  | guest x1 | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ                 | recorded 300/38, paid 300/38: yes | resumed, nothing repeated            |
| K5-H  | host x1  | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ                 | recorded 300/38, paid 300/38: yes | resumed, nothing repeated            |
| K6-G  | guest x1 | 2/1/2/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(b error) result(a) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ           | recorded 300/38, paid 300/38: yes | resumed, repeated lookup_a, lookup_c |
| K6-H  | host x1  | 2/1/2/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(b error) result(a) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ           | recorded 300/38, paid 300/38: yes | resumed, repeated lookup_a, lookup_c |
| K7-G  | guest x1 | 2/1/2/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(b error) result(a) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ           | recorded 300/38, paid 300/38: yes | resumed, repeated lookup_a, lookup_c |
| K7-H  | host x1  | 2/1/2/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(b error) result(a) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ           | recorded 300/38, paid 300/38: yes | resumed, repeated lookup_a, lookup_c |
| K8-G  | guest x1 | 1/1/2/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(a) result(b error) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ           | recorded 300/38, paid 300/38: yes | resumed, repeated lookup_c           |
| K8-H  | host x1  | 1/1/2/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(a) result(b error) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ           | recorded 300/38, paid 300/38: yes | resumed, repeated lookup_c           |
| K9-G  | guest x1 | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ                 | recorded 300/38, paid 300/38: yes | resumed, nothing repeated            |
| K9-H  | host x1  | 1/1/1/1                | 3                   | 0                 | 0/0                    | yes                                        | 2 full, 1 continuation | no partial lost; 3 messages                             | user system answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ                 | recorded 300/38, paid 300/38: yes | resumed, nothing repeated            |
| K10-G | guest x1 | 1/1/1/1                | 4                   | 1                 | 0/0                    | yes                                        | 2 full, 2 continuation | no partial lost; 3 messages                             | user system answer(error) answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ   | recorded 300/38, paid 300/38: yes | resumed, repeated 1 model request    |
| K10-H | host x1  | 1/1/1/1                | 4                   | 1                 | 0/0                    | yes                                        | 2 full, 2 continuation | no partial lost; 3 messages                             | user system answer(error) answer(toolUse) result(a) result(b) result(c) answer(toolUse) result(note) answer(stop); 0 missing, 0 differ   | recorded 300/38, paid 300/38: yes | resumed, repeated 1 model request    |
| K11-G | guest x4 | 0/0/0/0                | 4                   | 3                 | 400/12                 | yes                                        | 4 full                 | 6 chars then a reset (interrupted), 4 times; 0 messages | user system; 0 missing, 0 differ                                                                                                         | recorded 0/0, paid 400/12: no     | failed `unanswered`, `interrupted`   |
| K11-H | host x4  | 0/0/0/0                | 4                   | 3                 | 400/12                 | yes                                        | 4 full                 | 6 chars then a reset (interrupted), 4 times; 0 messages | user system; 0 missing, 0 differ                                                                                                         | recorded 0/0, paid 400/12: no     | failed `unanswered`, `interrupted`   |

"Log holds" lists the entries that the event log holds at the end, with the count of entries missing
from the log and of entries that differ from the library's file. `answer(toolUse)` is an answer that
calls tools, and `result(b error)` is an error result for `lookup_b`. The scripted model counts 100
input tokens for each request it answers and 1 output token for each text or argument piece it
sends.

Read the rows this way:

- **K2 to K4.** The library stores a partial answer about 100 ms after the first piece arrives. A
  request cut before that write, as in K2, leaves no entry, and its 100 input tokens and 3 output
  tokens are recorded nowhere. A request cut later leaves an aborted entry that holds the input
  tokens and the output tokens stored so far. The output tokens that the provider sent after the
  last stored partial are paid and not recorded: 6 of 45 in K3 and 22 of 61 in K4.
- **Client saw.** The library sends a client no reset event. For the points that cut a request in
  flight (K1 to K4 and K11), the column gives the characters that the client held when the kill
  came, which the answer of the repeated request then replaced. In K3 and K4 the store kept part of
  that text as an aborted entry. In K10 the scripted model refused the request before it sent any
  text, so the client held nothing to lose. The thin-loop spike sends a reset event there and
  reports it as "0 chars then a reset (error)".
- **K5.** The `beforeTool` hook ran twice for each of the 3 lookups, once in each guest, and each
  tool ran once.
- **K6.** A lookup with `replay: 'safe'` ran again, and its second call skipped `beforeTool`: the
  hook ran once for each lookup. `lookup_b`, with `replay: 'unsafe'`, never ran again, and the model
  read an error result for it.
- **K7.** `lookup_b` had finished on the host. The library still stored an error result for it,
  because its result was never stored. `afterTool` ran twice for `lookup_a` and `lookup_c`, once for
  each result.
- **K9.** The guest that takes over sends a full request, because the thread that a continuation
  names lives in the memory of the guest that died.
- **K10.** The request that came back overloaded is the repeated one, which a retry sends in any
  case. The kill during the delay cost no further request.
- **K11.** Only 4 kills happened. Each kill used one of the 4 attempts that the default retry
  setting allows (`maxRetries: 3`), and the fifth guest settled the turn as `unanswered` with the
  reason `interrupted`. The spike's restart limit of 5 never came into play. The 4 cut requests cost
  400 input tokens and 12 output tokens, and none is recorded. With `maxRetries: 10`, 6 kills cost 6
  cut requests (600/18 tokens, recorded 300/38 against 900/56 paid), and the seventh guest finished
  the turn with each tool called once.
- **K8.** The result of `lookup_a` was stored, and `lookup_b` and `lookup_c` were still running. The
  library ran `lookup_c` again and stored an error result for `lookup_b`.
- **Threads off.** With thread continuation off, the unkilled turn and K9 sent 3 full requests each,
  and each request's prompt started with the one before it.

Set these rows beside the [thin-loop spike's](../thin-loop-on-the-log/results.md#1-the-kill-points).
The 2 designs differ at 4 places. The thin loop has no K3 and no K10 for the guest. A kill of the
guest in K6 to K8 repeats no tool there, because its tools run on the host. Its cut request in K3
and K4 leaves no partial answer. Its K11 fails at the spike's own limit of 5, where this one fails
at the library's 4 attempts.

## What this design adds

### A kill of the host between the library's commit and the copy

`[measured]` The host was killed after a commit that wrote an entry and before the copy. At the
kill, the log lacked 1 entry. The guest reported `storage_failed` and closed. When the host started
again it copied the entry before it listened. The turn then finished with 0 entries missing, 0
copied twice and 0 that differ, each tool called once and 3 model requests.

### 2 owners of one file

`[measured]` Two harnesses opened the same `pi.db`, each through its own connection, while the first
had a tool running. The first settled its turn `done`. The second failed with "Session failed after
a storage error; close and reopen it" and reported `storage_failed` with the cause "ID 13 already
belongs to entry". `[guess]` Each harness had taken IDs from its own connection, and the store
refused an ID that the other had used. That refusal is no lease: a stale guest that takes its IDs
through the one host met no such refusal, as the next section shows. The tool, declared `safe`, ran
once in each. The file ended with one answer: user, system, answer with a call, result, final
answer.

### A stale guest that outlives its lease

`[measured]` A first guest was held inside `lookup_b` and `lookup_c`, a second guest took the
conversation over and finished the turn, and the first was then released.

| Host answers                               | First guest after its release                                                | Entries at the end | Tool runs (a/b/c/note) | Model requests |
| ------------------------------------------ | ---------------------------------------------------------------------------- | ------------------ | ---------------------- | -------------- |
| every connection                           | made 15 more commits: 2 tool results, a second note call and a second answer | 2 final answers    | 1/1/2/2                | 5              |
| the newest connection's storage calls only | its next 2 storage calls were refused, and it exited with code 1             | 1 final answer     | 1/1/2/1                | 3              |

The library has no lease and no check of its own that stopped the first guest: with every connection
answered, `write_note` ran twice and both guests settled `done`. The first guest made 0 commits
while the second was working, so the damage came only after the tools returned.

### Erasure of one entry

`[measured]` The probe erased the entry that holds the result of `lookup_b`.

| Step                                                   | Event log record | Library file                                                                     |
| ------------------------------------------------------ | ---------------- | -------------------------------------------------------------------------------- |
| Before                                                 | readable         | 1 `entries` row holds the text, and 6 copies in the file and its write-ahead log |
| After nixie removed the record's key                   | shredded         | unchanged: 1 row and 6 copies                                                    |
| After an `UPDATE` of the row by hand, and a checkpoint | shredded         | 0 rows, and 1 copy left in the file                                              |
| After `VACUUM`                                         | shredded         | 0 rows and 0 copies                                                              |

The library has no call that erases or rewrites an entry `[code]`. The copy that the checkpoint left
is in a page that SQLite had freed `[guess]`. After the hand edit, the next turn's first request
held the `[erased]` mark and not the text, and the copy check reported that entry 16 differs from
the record the log holds. The text was in no other table: `tasks`, `submissions`, `documents` and
`document_revisions` held 0 rows with it.

### The pair of files restored from different moments

`[measured]` Two turns ran, and the probe kept copies of both files after turn 1, in the middle of
turn 2 and after turn 2. It then restored a mixed pair and submitted turn 2 again with the same
request ID.

| Restored pair                                  | Missing from the log at restore | Tools that ran again (a/b/c/note) | Model requests | Entries that differ from the log |
| ---------------------------------------------- | ------------------------------- | --------------------------------- | -------------- | -------------------------------- |
| library file after turn 1, log after turn 2    | 0                               | 1/1/1/1                           | 3              | 8                                |
| library file from mid turn 2, log after turn 2 | 0                               | 0/0/0/1                           | 2              | 3                                |
| library file after turn 2, log after turn 1    | 8                               | 0/0/0/0                           | 0              | 0                                |

With an older library file, the library repeats work that the log already records, unsafe tools
included, and gives the new entries IDs that the log holds for other content. The copy skips those
IDs, so the log keeps the first version and the 2 files disagree. A newer library file is harmless:
the host copied the 8 missing entries when it started.

### An upgrade of the library with work in flight

`[measured]` A guest and a host on 1.7.0 were killed, and a guest and a host on 1.8.0 opened the
same file. The library moved its schema from version 2 to version 3 when it opened.

| State at the kill, written by 1.7.0 | Tasks at the kill                     | After 1.8.0 opened the file                                                                |
| ----------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------ |
| 3 tool calls in flight              | 1 generation waiting, 3 tools running | settled `done`; tool runs 2/1/2/1, `lookup_b` an error result; 3 model requests; 0 missing |
| a retry delay parked                | 1 generation sleeping                 | settled `done`; tool runs 1/1/1/1; 4 model requests, 1 of them the retry; 0 missing        |

The rows match K6 and K10 on one version. The probe did not open a file written by 1.8.0 with 1.7.0.

### A long stream beside a tool that kills the process

`[measured]` One conversation streamed an answer of about 5 seconds. A second conversation in the
same process called a tool that killed the process after 1 second, on every start. After 14 crashes
the first conversation settled `unanswered` with the reason `interrupted`. It had sent 4 requests,
each cut, and stored 4 aborted answers. `[guess]` Each crash that caught a request in flight used
one of that conversation's 4 attempts, and the other 10 crashes fell inside a retry delay and used
none. A conversation is charged for a crash that another conversation caused.

### nixie's action declarations mapped to `replay`

`[code]` `map-replay.ts` reads the first `execution` and the first `effects` that each tool file
declares. It read 147 files and sorted 97. The counts are of files, and the scan reads no tool that
builds its declaration elsewhere.

| Group                                    | Tools | `replay`                 | Reason                                                                                                                     |
| ---------------------------------------- | ----- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| queued                                   | 24    | `safe` under a condition | the call only proposes an action, and the queue returns the earlier action only for a rerun that meets the condition below |
| direct, effects `read` or `fetch` only   | 33    | `safe`                   | the call changes nothing                                                                                                   |
| direct, another effect                   | 40    | `unsafe`                 | the call changes something when it runs                                                                                    |
| direct, effects declared in another file | 50    | not sorted               | the scan reads one file at a time                                                                                          |

The 40 unsafe tools declare `note` (29), `memory_write` (5), `policy_widen` (2), `schedule` (2),
`policy_narrow` (1) and `code_run` (1). Each is a tool that the library reports as interrupted when
the process dies after the tool finished and before its result was stored, as `lookup_b` was at K7
`[measured]`. The model then reads an error for a note or a memory write that happened.

The 24 queued tools are safe only under a condition. nixie's queue returns the earlier action when
the rerun comes from the same task with an equal action hash, and from the same step or while the
earlier action is still pending or unknown, as
[the actions doc](../../docs/architecture/core/actions.md) says `[code]`. The scan checks none of
that, and no row here ran a queued tool twice. A rerun from another step after the action settled
proposes a second action. A tool whose own write is idempotent by a key the host derives from the
call ID can declare `safe` instead `[guess]`.

### Where nixie's policy decision sits

`[measured]` The library calls `beforeTool` in the guest, a different number of times than the tool
runs: twice for one call at K5, and once for 2 calls at K6, because a safe rerun skips the hook. A
policy decision in `beforeTool` is therefore not made for each execution. In this spike every tool
call crosses to the host (`runTool`), and the host saw every execution: 2 for each safe lookup at
K6. `[guess]` The policy decision belongs there, in the host's handling of the call, keyed by the
tool call ID so that a rerun of an allowed call reads the earlier decision.

### What stands in for a user message that interrupts

`[measured]` A second message was sent 1 second into an answer that streams for about 5 seconds.
Both time columns count from the moment the first message was submitted. The probe sent the second
message at 1,001 ms in the first row and at 1,002 ms in the second.

| Way                                     | Call returned at | Next request started at | First input             | Stored entries                     | Next request holds                                |
| --------------------------------------- | ---------------- | ----------------------- | ----------------------- | ---------------------------------- | ------------------------------------------------- |
| `submit` with `whenBusy: 'steer'`       | 1,003 ms         | 6,285 ms                | `done`                  | user, answer, user, answer         | both user messages and the whole first answer     |
| `root.abort()`, then `submit`, together | 1,063 ms         | 1,064 ms                | `unanswered`, `aborted` | user, aborted answer, user, answer | both user messages, and no part of the cut answer |

A steering input never cuts the model call in flight: it waits for the answer to end. An abort
followed by a new input is the stand-in. The partial answer stays in the store as an aborted entry,
and the model does not read it on the next request.

### Which side compacts

`[measured]` With `compaction.enabled: false`, 3 turns ran and the library compacted nothing by
itself. The host then called `root.compact()`.

| Who writes the summary                                          | Model calls for the summary | Stored summary   |
| --------------------------------------------------------------- | --------------------------- | ---------------- |
| the library                                                     | 1                           | the model's text |
| the host, through a `beforeCompact` hook that returns a summary | 0                           | the host's text  |

The hook received the reason (`manual`), the 5 entries to summarize and the first entry kept. nixie
can therefore decide when to compact and write the summary, and the library stores the result as a
`pi.compaction` entry and builds later requests from it.

### A new guest process and the prompt cache

`[measured]` Live, with instructions that are new for each row: about 19,000 tokens by Claude's
count and 13,500 by the plan's. Each cell is input / cache read / cache write tokens for Claude, and
input / cached for the ChatGPT plan, as the stored answer records them.

| Request                                         | Claude, threads on | Claude, threads off | ChatGPT plan |
| ----------------------------------------------- | ------------------ | ------------------- | ------------ |
| 1: lookups                                      | 4 / 0 / 19,699     | 4 / 665 / 19,034    | 13,514 / 0   |
| 2: note                                         | 2 / 19,699 / 288   | 2 / 19,699 / 288    | 317 / 13,312 |
| 3: answer                                       | 2 / 19,987 / 140   | 2 / 19,987 / 140    | 242 / 13,440 |
| first request of a new guest process, next turn | 4 / 20,127 / 48    | 4 / 20,127 / 48     | 154 / 13,568 |

Across a kill at K9 and a new guest process:

| Request                 | Claude           | ChatGPT plan |
| ----------------------- | ---------------- | ------------ |
| 1: lookups, first guest | 4 / 665 / 19,033 | 13,514 / 0   |
| 2: note, second guest   | 2 / 19,698 / 273 | 317 / 13,312 |
| 3: answer, second guest | 2 / 19,971 / 98  | 242 / 13,440 |

A new guest process reads the whole prefix from the cache on its first request, with both providers,
after a kill and on a later turn. On Claude the new process sends a full request that opens a new
thread (49 kB against 0.4 kB for a continuation), and it is billed the same cache read. On the
ChatGPT plan every request is full. The second guest process sent the same `prompt_cache_key` as the
first `[measured]`, so the library keeps that ID in its store `[guess]`. The 665 tokens that a first
request reads on Claude are the part of the prompt that every row shares `[guess]`.

On the Claude token `[measured]`, pi-ai sends a fixed first system block, "You are Claude Code,
Anthropic's official CLI for Claude.", and puts the instructions in a second block inside
`<instructions>` tags. Both blocks, the last scenario tool and the last message carry a cache mark.
It adds a fifth tool, `__pi_deferred_placeholder__`, marked for deferred loading, and sent the 4
scenario tools under their own names. pi-ai changes the letter case of a tool name that matches one
in a fixed list of 17 names `[code]`, and none of the 4 did.

With `maxRetries: 0`, the second guest at K9 sent nothing and settled the turn `unanswered`,
`interrupted` `[measured]`: a restart uses an attempt even when no request had left.

### The ChatGPT plan sign-in through the library

`[measured]` pi-ai's `openai-codex` provider was pointed at the model gateway's plan route, with a
stand-in token in the shape of a JWT whose claim holds a made-up account ID. The gateway holds the
real login.

| What the guest sent                                                             | Outcome                                                                                                 | Reached the provider |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------- |
| the provider's own request                                                      | refused: "the model gateway refuses a request to codex-plan that lacks its route key"                   | no                   |
| the address and the bearer changed                                              | refused: "the model gateway needs a JSON body that names its model and asks for no background response" | no                   |
| the address and the bearer changed, the body sent plain, the account header cut | answered; the turn settled `done`                                                                       | yes                  |

The provider and the gateway disagree on 4 points, and the guest's `fetch` wrapper changed each one:

- The provider asks for `<base>/codex/responses`. The gateway answers `<route>/responses` or
  `<route>/v1/responses` `[code]`.
- The provider sends its token as the bearer and lets no header option replace it `[code]`. The
  gateway takes only the route key as the bearer.
- The provider compresses the body with zstd. The gateway reads the body as JSON to check its model.
- The provider sends the account ID it decoded from the token as `chatgpt-account-id`. The gateway
  passes request headers on unchanged `[code]`, so the stand-in ID would reach the provider. The
  wrapper cut the header, and the provider answered without it.

The provider needs the token only for its shape: any 3-part token with the claim passes `[code]`.
The usage that each stored answer holds equals the gateway's count for the same request, on all 4
requests of the unkilled turn `[measured]`.

## Answers for the design

1. **What keeps a stale guest from writing the library's file.** Nothing in the library. The host
   must refuse it: when the host answered storage calls from the newest connection only, the stale
   guest wrote nothing and exited `[measured]`. The host in this spike refuses only storage calls,
   and a design must refuse a stale guest's tool calls the same way `[guess]`.
2. **Where the policy decision sits.** In the host's handling of each tool call, not in
   `beforeTool`, which ran 2 times for 1 execution and 1 time for 2 executions `[measured]`.
3. **What stands in for a user message that cuts the model call.** `root.abort()`, then a new input.
   The abort and the new input together returned 61 ms after the probe sent them, and the next
   request left 1 ms after that. A steering input returned in 2 ms, and its request waited 5.3
   seconds for the answer to end `[measured]`.
4. **Who compacts.** Either. With automatic compaction off, the host starts each compaction and a
   `beforeCompact` hook stores the host's summary with 0 model calls from the library `[measured]`,
   which fits [decision 0015](../../docs/decisions/0015-own-compaction.md).
5. **Whether the ChatGPT plan login works behind a stand-in token.** Yes, with 4 changes between the
   provider and the gateway `[measured]`. The stand-in token works as a shape only, and the account
   ID it carries must not reach the provider, or must be the real one.

## Live requests

The spike sent 20 live requests of the 40 allowed: 11 to Claude (4 for the turn and the new guest, 3
for the kill, 4 with threads off) and 9 to the ChatGPT plan (1 for the sign-in, 4 for the turn and
the new guest, 1 for the kill with no retry, 3 for the kill). The 3 sign-in requests that the
gateway refused, 2 of the first kind and 1 of the second, reached no provider.

## Untested

- A guest inside an imp. The guest and the host were 2 processes on one machine, joined by a Unix
  socket.
- A request with the stand-in account ID left in its header, which would have sent a made-up ID to
  the provider with a real login.
- A file written by 1.8.0 opened by 1.7.0, and an upgrade with a compaction or a subagent in flight.
- The cache after the provider's cache lifetime passed, and the web socket transport of the plan
  provider. Every live request went over plain HTTP with provider retries off.
- A host that refuses a stale guest's tool calls, and 2 hosts.
- The library's automatic compaction, and a compaction cut by a kill.
- Erasure of an entry that a compaction summary already quotes.
- The 50 tools whose effects sit in another file, and whether each unsafe tool could declare `safe`.
- A queued tool that runs twice. The condition under which nixie's queue returns the earlier action
  is read from the actions doc and was not run.
- A live kill inside a model stream. Every scripted kill-point row ran on the scripted model, and
  the live rows killed only at K9.
- A lint of the spike's files: the repo's lint config ignores `research/`. The folder has no
  `typecheck` script, and `tsc --noEmit -p .` passes in it.
