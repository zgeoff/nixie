# Results: the loop harness, one step for each model request

Read this file when you fix or build from the
[loop harness design](../../docs/design/queue/loop-harness/README.md): it holds every table of the
spike, the answer to each question of its issue, and each place where the design could not be built
as written. The [README](README.md) says what the spike is and how to run it.

Each result carries one mark: `[measured]` for a result of this spike, `[code]` for a fact read in
code, and `[guess]` for the rest. A sentence that says how a row ran or what a column counts carries
none. The spike's rows ran on 2026-12-09 against `@earendil-works/pi-ai` 1.8.0.

## What the spike built

- The host is one process that holds the task's lease. It runs task steps until the turn ends. Each
  step reads the records, calls `pickStepState`, and sends at most one request to a new guest
  process. `[measured]`
- The guest reads one `request` frame, sends one request through the provider package with no retry,
  and writes one `answer` or `failed` frame. The host keeps the guest alive until the step commits,
  so a kill of the guest during a tool round kills a live process. `[measured]`
- The log is the spike's own table in `nixie.db`, behind nixie's writer. It holds the design's 5
  transcript kinds, `tool_called` and `tool_result` with a call key, and stand-ins for an inbox
  record, the step commit, the step error and the restart sweep's interruption record. `[measured]`
- Every write of a step is one transaction that first checks a lease generation. `[measured]`
- The spike stands in for 5 parts of the design with less than the design asks for. `[measured]`
  - `settleOpenCall` looks a call up in the action queue only. It never finds an open proposal, and
    stores "outcome unknown" where the design would return the proposal.
  - The lease check compares the generation alone, and not the started step key or the lease's
    expiry.
  - A request that the model API refuses for its credential is a step error like any other. The
    design holds such a turn for you.
  - `model.turn_ended` holds the outcome and the read cursor, and no sum of the turn's usage.
  - The transcript records hold no model ID and no profile ID.
- `lookup_a` and `lookup_c` are direct tools. `lookup_b` and `write_note` are queued: their call
  stores an action hash and queues an action in a table that stands in for the action queue. An
  action that was running when its holder died becomes `unknown` and never runs again. `[measured]`
- The scripted model plays the scenario, and calls a tool once more when its result is an error or
  names an unknown outcome. That is the worst case for repeated tools. `[measured]`

## Kill points

Each row killed the guest (G) or the host (H) once at the point, in the state the point names. The
driver or the host waited for that state and used no timer. K2 kills when the scripted model has
streamed 3 pieces of text and stalled. K6 kills when all 3 intents are stored and all 3 side effects
are running. K7 kills when all 3 side effects have returned and no result is stored. K8 kills when
the result of `lookup_a` is stored and the other 2 side effects are running. K9 kills after every
result is stored and before the step commit, and K9b kills after the step commit. K4-G kills the
guest only after a stream that ended with a whole answer, and the guest writes the kill to the row's
events as it happens.

The driver stops a host that runs 30 s. A row whose host the driver stopped, or whose host died with
no kill of the row in its events, ends as `failed` and never counts as a kill. A row that asks for a
kill and logs none ends as `failed` too. No row here ended in either way. `[measured]`

"Requests repeated" counts each send of a body that an earlier request had already sent. "Repeated
tokens" counts the tokens of each request whose answer never reached the log, so a K11 row counts 2
repeated requests and the tokens of all 3.

In every row the request kind was `full`. Each request's prompt started with the one before it once
2 things are left out: the provider package's empty last message, and its `cache_control` marks. The
package puts a mark on the newest block of each request and takes it off the block that held it in
the request before, so the bytes of that one block differ between 2 requests. The client saw no
partial text in any row, because the design sends a reply when its message is stored. `[measured]`

| Point | Killed   | Tool runs (a/b/c/note) | Requests sent | Requests repeated | Repeated tokens in/out | Client saw | Usage recorded and paid          | Outcome                                                                                                                                 |
| ----- | -------- | ---------------------- | ------------- | ----------------- | ---------------------- | ---------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| K0    | nothing  | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | nothing repeated                                                                                                                        |
| K1-G  | guest    | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 2174/62 and 1876/62, 1 estimated | resumed, nothing repeated                                                                                                               |
| K1-H  | host     | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 2174/62 and 1876/62, 1 estimated | resumed, nothing repeated                                                                                                               |
| K2-G  | guest    | 1/1/1/1                | 4             | 1                 | 466/5                  | 3 messages | 2174/62 and 2342/67, 1 estimated | resumed, repeated 1 model request                                                                                                       |
| K2-H  | host     | 1/1/1/1                | 4             | 1                 | 466/5                  | 3 messages | 2174/62 and 2342/67, 1 estimated | resumed, repeated 1 model request                                                                                                       |
| K3    |          |                        |               |                   |                        |            |                                  | no such point: the design stores no partial answer                                                                                      |
| K4-G  | guest    | 1/1/1/1                | 4             | 1                 | 466/25                 | 3 messages | 2174/62 and 2342/87, 1 estimated | resumed, repeated 1 model request                                                                                                       |
| K4-H  | host     | 1/1/1/1                | 4             | 1                 | 466/25                 | 3 messages | 2174/62 and 2342/87, 1 estimated | resumed, repeated 1 model request                                                                                                       |
| K5-G  | guest    | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed, nothing repeated                                                                                                               |
| K5-H  | host     | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed, nothing repeated                                                                                                               |
| K6-G  | guest    | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed, nothing repeated                                                                                                               |
| K6-H  | host     | 2/1/2/1                | 4             | 0                 | 0/0                    | 4 messages | 3011/92 and 3011/92              | resumed; `lookup_a` and `lookup_c` settled as unknown and `lookup_b` as an unknown action; the model asked again, and a and c ran again |
| K7-G  | guest    | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed, nothing repeated                                                                                                               |
| K7-H  | host     | 2/1/2/1                | 4             | 0                 | 0/0                    | 4 messages | 2893/88 and 2893/88              | resumed; a and c settled as unknown and `lookup_b` as its finished action; the model asked again, and a and c ran again                 |
| K8-G  | guest    | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed, nothing repeated                                                                                                               |
| K8-H  | host     | 1/1/2/1                | 4             | 0                 | 0/0                    | 4 messages | 2866/88 and 2866/88              | resumed; `lookup_c` settled as unknown and `lookup_b` as an unknown action; the model asked again, and c ran again                      |
| K9-G  | guest    | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed, nothing repeated                                                                                                               |
| K9-H  | host     | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed, nothing repeated: the next step only committed                                                                                 |
| K9b-G | guest    | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed, nothing repeated                                                                                                               |
| K9b-H | host     | 1/1/1/1                | 3             | 0                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed, nothing repeated                                                                                                               |
| K10-G |          |                        |               |                   |                        |            |                                  | no such point: no guest runs during a retry delay                                                                                       |
| K10-H | host     | 1/1/1/1                | 4             | 1                 | 0/0                    | 3 messages | 1876/62 and 1876/62              | resumed; the refused request went out again after the delay                                                                             |
| K11-G | guest x3 | 0/0/0/0                | 3             | 2                 | 1398/15                | 0 messages | 894/0 and 1398/15, 3 estimated   | failed: the third step error                                                                                                            |
| K11-H | host x3  | 0/0/0/0                | 3             | 2                 | 1398/15                | 0 messages | 894/0 and 1398/15, 3 estimated   | held for you: 3 requests in a row with no answer                                                                                        |

What the log held in each row is in the row's file in `runs/`. Git ignores `runs/`, so run the row
to get its file, as the [README](README.md#run-it) says. A row with one kill of the host holds one
`task.step_interrupted` record, except K9b-H and K10-H, where no step was running. A row that cut a
request holds one `model.request_ended` record. `[measured]`

### What the rows show

- A kill of the guest loses nothing but an open request. At K5 to K9b the guest holds nothing the
  host needs, and the step goes on as if the guest were alive. `[measured]`
- A request that never left the host is charged an estimate. In K1-G and K1-H the model received 3
  requests, and the log counts 4, the fourth with 298 estimated input tokens. `[measured]`
- The estimate is far from the count. For a first request it is 1 token for each 4 bytes of the
  input: 298 where the scripted model counted 466, and 5,106 where the live model counted 8,050. The
  serialized input leaves out what the provider package adds. `[measured]`
- A host kill in the middle of a round never runs a call again by nixie's choice. It costs one more
  model request when the model asks again, and a direct tool then runs twice. A tool that finished
  before the kill, as in K7-H, runs twice the same way. `[measured]`
- A K11 row asks for 6 kills of one request, as K11 did in the thin-loop spike, and the task stops
  at the third. The design says a task fails at the fourth interruption of one step, and no row
  reaches a fourth. 3 guest kills are 3 step errors with the reason `guest`, and the third fails the
  task, so the rule that holds the turn after 3 unanswered requests never runs for a guest that
  dies. 3 host kills are 2 step errors with the reason `interrupted`, and then the unanswered rule
  holds the turn. That hold is the step's third step error, and the design does not say whether a
  step error that waits for you also counts toward the limit of 3. `[measured]`

## Queued actions across a kill

| Row     | Kill                                                              | Duplicate check  | `lookup_b` actions | `lookup_b` runs | What happened                                                                                            |
| ------- | ----------------------------------------------------------------- | ---------------- | ------------------ | --------------- | -------------------------------------------------------------------------------------------------------- |
| Q9a-H   | host, between the intent of `lookup_b` and its action             | the turn's steps | 1                  | 1               | the call settled as unknown, the model called again, and that call queued the one action                 |
| K6-H    | host, while the action ran                                        | the turn's steps | 1                  | 1               | the action became `unknown`, the call settled as that action, and the model's second call queued nothing |
| Q9-turn | host, after every side effect returned and before any result (K7) | the turn's steps | 1                  | 1               | the call settled as its finished action, and an equal call 2 steps later returned that action            |
| Q9-step | the same                                                          | one step         | 2                  | 2               | an equal call 2 steps later queued a second action, as the queue does today for an action that is done   |

The design's change to the action queue, which matches an equal call from any step of the turn, is
what keeps Q9-turn at one action. `[measured]`

## Equal bytes from 2 guest processes

The scripted model hashes each request body as its bytes arrive, before any parse. In K2-G, K2-H,
K4-G, K4-H, K10-H and both K11 rows, the request that a second guest process sent hashed the same as
the request the first had sent. `[measured]`

On the live model, the guest hashes the body it hands to `fetch`. In the `kill-K4-G` row, the first
guest died after its stream ended, and the second guest's body hashed the same: `8348f6de74be` both
times. The second request read 8,046 tokens from the cache and wrote none. Each request carried the
transcript's cache key as the package's session ID. `[measured]` The first request most likely wrote
that cache entry: the log holds only an estimate for a request whose answer was lost, so no count
shows who wrote it. `[guess]`

## Live rows on a Claude plan login

Every live row ran `claude-haiku-5-5` through a local stand-in for the credential broker. The
stand-in is a proxy in the driver's process, on a path that the driver makes at random for each
start. It puts the plan token in the bearer header of a request that carries the stand-in, and
refuses every other request. The guest held `sk-ant-oat-broker-placeholder`, sent it in the bearer
header on every request, and sent no `x-api-key` header. The saved rows hold 18 live requests, 3 of
them refused. `[measured]` One more request went out in a try whose row was not saved. It counts
toward the spike's budget of 40, and no result here rests on it.

| Row                           | Requests | Tool runs (a/b/c/note) | Cache read per answered request | Cache write per answered request | Outcome                                   |
| ----------------------------- | -------- | ---------------------- | ------------------------------- | -------------------------------- | ----------------------------------------- |
| `turn`                        | 3        | 1/1/1/1                | 0, 8,046, 8,338                 | 8,046, 292, 114                  | done                                      |
| `kill-K9-H`                   | 3        | 1/1/1/1                | 671, 8,046, 8,338               | 7,375, 292, 95                   | done after 1 kill of the host             |
| `kill-K4-G`                   | 4        | 1/1/1/1                | 8,046, 8,046, 8,338             | 0, 292, 95                       | done; the first request's answer was lost |
| `images`                      | 4        | none                   | 671, 8,006, 7,910, 8,112        | 7,335, 36, 202, 29               | done                                      |
| `too-many-images`, 101 images | 1        | none                   | 671                             | 8,026                            | done                                      |
| the same with 601 images      | 3        | none                   |                                 |                                  | failed: HTTP 400 on each of 3 tries       |

- The prompt cache holds with a new guest process for each step, with both processes on one machine
  and no sandbox. `[measured]`
- A signed reasoning block went back in the next request, from a record and through a new process,
  and the model API accepted it in each of the 9 requests that carried one. No answer held a signed
  text block. `[measured]`
- The 671 tokens that a first request reads are the line the provider package puts first in the
  system prompt and the tools before nixie's text, which an earlier row had cached. `[guess]`

### What the provider package changes on a plan token

- It sends the user agent `claude-cli/2.1.322`, and the beta flags `claude-code-20250219` and
  `oauth-2025-04-20` beside 3 of its own. `[measured]`
- It sends 2 system blocks. The first is "You are Claude Code, Anthropic's official CLI for
  Claude.", and the second is the system prompt from the frame. `[measured]`
- It sent the 4 tool names unchanged, and added a fifth tool, `__pi_deferred_placeholder__`, which
  it marks as never loaded. `[measured]`
- It renames a tool only when the tool's name, in lower case, equals one of 17 names: `read`,
  `write`, `edit`, `bash`, `grep`, `glob`, `askuserquestion`, `enterplanmode`, `exitplanmode`,
  `killshell`, `notebookedit`, `skill`, `task`, `taskoutput`, `todowrite`, `webfetch` and
  `websearch`. It then sends the name in another case, such as `Skill`, and maps a call back to the
  declared name. `[code]`
- A nixie tool whose whole name is one of those 17 would read to the model in another case than
  nixie's prompt writes it. A search of the tool definitions in `modules/` and `apps/` for such a
  name found none. `[code]`
- It ends each request with one more message, `{"role":"system","content":[]}`, which carries the
  effort. The message moves to the end of each request, and the cache rows above held with it.
  `[measured]`

## Images

The scripted row `IMG` ran 3 turns on a profile limit of 4 images: 3 images, then 3 more, then 2
more. `[measured]`

| Request        | Images sent | Markers sent | What the step did                                                  |
| -------------- | ----------- | ------------ | ------------------------------------------------------------------ |
| turn 1, 3 of 3 | 3           | 0            | nothing                                                            |
| turn 2         | 3           | 3            | wrote an `images` record: the first 3 images became markers 1 to 3 |
| turn 3         | 2           | 6            | wrote a second `images` record: markers 1 to 3 kept, 4 to 6 added  |

- The marker IDs of the first 3 images were the same in the last 2 requests. `[measured]`
- The record that holds the newest images stayed whole in turn 2, though its 3 images pass half of
  the limit. `[measured]`
- The prompt stopped being a prefix of the next one at each `images` record, and at no other
  request. `[measured]`

The live row `images` ran 4 turns on a profile limit of 2 images. `[measured]`

| Turn | Message                 | Images sent | Markers sent | Cache read | What the model said                  |
| ---- | ----------------------- | ----------- | ------------ | ---------- | ------------------------------------ |
| 1    | 2 swatches              | 2           | 0            | 671        | named a medium blue and a mint green |
| 2    | a question              | 2           | 0            | 8,006      | compared the 2                       |
| 3    | 1 more swatch           | 1           | 2            | 7,910      | named a deep raspberry pink          |
| 4    | "How many can you see?" | 1           | 2            | 8,112      | "I can still see all three swatches" |

- The request that held the markers read 7,910 tokens from the cache and wrote 202. `[measured]` The
  counts do not say which part of the prompt was read. The system prompt and the tools come before
  the first marker, so they are most likely what was read, and in a long transcript every message
  after the first marker would be written again. `[guess]`
- The model said it could still see 2 images that the request no longer held. The marker
  `<dropped-image id="…" n="1"/>` did not tell it that the picture is gone. `[measured]`

### Too many images

- `claude-haiku-5-5` took 101 images in one request. `[measured]`
- A first try at 601 images sent 256, because the spike keyed a record's attachments by digest and
  the generated images held only 256 distinct ones. The model API answered it, and the row was not
  saved, so 256 images is no result of this spike. `[guess]`
- The scripted row `IMG-OVER` put 3 images in one message on a profile limit of 2. The step sent no
  request, and the turn waited for you with the reason `overflow`. The design ends such a request as
  an overflow, which compacts once. The spike builds no compaction. `[measured]`
- With 601 images the model API answered HTTP 400 with `invalid_request_error` and the message "too
  many images and documents: 601 + 0 > 600". `[measured]`
- The provider package reported that as a plain API error. Its overflow check did not match it.
  `[measured]`
- The step therefore threw a step error, sent the same request again twice, and failed the task on
  the third step error. `[measured]`

## The questions of the issue

Each answer opens with its mark: measured in this spike, read in code, or not measured.

1. **Does the guest behave the same inside a real sandbox, at K2, K6 and K9?** Not measured. No row
   ran in a sandbox, because the spike's host imports nixie's writer by path and needs the whole
   checkout.
2. **What does the provider package send when the guest holds a stand-in and a broker adds the real
   credential?** Measured for a Claude plan login, with a local stand-in for the broker and not
   nixie's own. The package sends the plan's request shape with the stand-in in the bearer header.
   That it picks the shape from the prefix `sk-ant-oat` is read in code.
3. **Is a stored assistant message with a signed text block accepted after a JSON round trip?** Not
   measured: no Claude answer held a signed text block. A signed reasoning block was accepted in 9
   requests, which is measured.
4. **What does the cache read after an erasure and after a compaction?** Not measured. The spike
   opens one transcript for each log and builds no forget and no compaction. The live `images` row
   measured one change in the middle of a transcript: the cache read fell from 8,006 to 7,910
   tokens.
5. **Does the model gateway's count include a cut request's tokens?** Read in code, and not
   measured: no row ran the gateway. `pickReplyCharge` in
   `apps/model-gateway/src/proxy/pick-reply-charge.ts` has 3 answers for a reply that is not whole.
   It charges nothing when the gateway marks the reply as not spent. It charges an estimate when the
   reply has one with a bound. It marks the count as lost when the reply has no estimate, or an
   estimate with no bound.
6. **Do the kill points hold on one step for each request, with a new guest process for each step?**
   Measured on a scripted model, with both processes on one machine: yes, as the kill-point table
   shows.
7. **Does the prompt cache hold with a new guest process for each step, in a real sandbox?**
   Measured with a new guest process for each step, on `claude-haiku-5-5`: yes. Not measured in a
   sandbox.
8. **Does a whole turn with tools work on a Claude plan token behind the broker?** Measured behind
   the local stand-in, and not behind nixie's broker: yes, with 3 requests, 4 tool calls and one
   answer.
9. **Does one action exist when a queued tool is killed between its intent and its result, and the
   model then makes an equal call?** Measured against the spike's stand-in for the action queue: yes
   with the design's duplicate check, in 3 rows, and no with a check over one step, in 1 row.
10. **Are the request bodies equal when 2 guest processes send one input, with the cache key set?**
    Measured: yes, by the hash of the raw bytes, in 7 rows on the scripted model and 1 row on the
    live model.
11. **Does a request with images work through the guest, and what does the cache read after a batch
    of old images becomes markers?** Measured: the model named each image's colour, and the cache
    read was 8,006 tokens before the markers, 7,910 on the request that held them, and 8,112 on the
    next.
12. **What does each provider answer to too many images, and does the provider package report it as
    an overflow?** Measured for the Claude API: it refuses 601 images with HTTP 400, and the package
    does not report an overflow. Not measured: too many image bytes, and any ChatGPT plan row.

## Where the design could not be built as written

Each item is a place where the spike had to guess, or where a rule of the design gave a result the
design does not name. Each ends with its evidence, which is `[measured]` unless the item marks it
`[code]`. Fixing the design from this list is the next step, in
[GEO-2978](https://linear.app/zgeoff/issue/GEO-2978).

- **The 2 stop rules meet.** The design says a task fails at the fourth interruption of one step,
  and that 3 unanswered requests hold the turn. 3 guest deaths fail the task first, and 3 host kills
  hold the turn at the third. The design also does not say whether the `requests_unanswered` step
  error counts toward the limit of step errors. Evidence: K11-G ended `failed step_errors:guest` and
  K11-H ended `held requests_unanswered`, each after 3 requests.
- **The step-error limit is 3.** The design's "fourth interruption" needs a limit of 4. Evidence:
  `DEFAULT_MAX_STEP_ERRORS` in `modules/tasks/src/step/default-max-step-errors.ts` is 3. `[code]`
- **A request that never left is counted.** A kill between `model.request_started` and the frame
  leaves an open request, and the next step charges it an estimate. The design counts every started
  request on purpose, and the estimate here is for tokens nobody paid. Evidence: K1-G and K1-H
  recorded 2174 input tokens where the scripted model counted 1876.
- **The estimate has no good source for a first request.** 1 token for each 4 bytes of the
  serialized input is 36% under the count, because the provider package adds text and tools of its
  own. Evidence: 298 against 466 on the scripted model, and 5,106 against 8,050 on the live model.
- **A refused request is retried as any step error is.** The design names the refusals that wait for
  you, and an `invalid_request_error` is not among them. Evidence: the live row with 601 images sent
  one request 3 times, and each got HTTP 400.
- **Too many images is not an overflow.** The design ends a request whose newest record alone passes
  the image limit "as one that failed with `overflow` does". The provider package reports the model
  API's refusal as a plain error, so an adapter has to name it. Evidence: the same row's
  `model.request_ended` records hold the error `api_error`.
- **`ModelAnswer` has no `invalid_request` error, and the provider package has no refusal stop.**
  Evidence: the adapter in `run-guest.ts` reads the package's raw stop reason to tell a refusal from
  an end, and matches error text to pick an error kind. `[code]`
- **`AnswerBlock` drops fields the package reads on replay.** The package keeps a reasoning block
  only when the assistant message names the same provider, API and model as the request. A call
  block has no place for the signature that the package keeps on a call for some providers.
  Evidence: the adapter fills those 3 from the frame's profile, and the 9 requests that carried a
  signed reasoning block were accepted.
- **The package's messages need a timestamp.** The design says an adapter adds no time. Evidence:
  the adapter sets each to 0, and the request bodies were equal in 8 rows.
- **A marker needs to name its image.** The design stores markers as a list, "oldest first", and a
  builder that hands them out in the order it renders gives a result's image the wrong marker when
  the results of one round are stored out of call order. Evidence: the spike's first builder did so.
  Its markers now hold the record and the place of the image each stands for.
- **`serializeInput` cannot build a sorted object.** An object lists a key that reads as a whole
  number before every other key, whatever order it was built in. Evidence: the spike's first
  serializer gave `{"2":"a","10":"b"}`, and the one that writes each object itself gives
  `{"10":"b","2":"a"}`.
- **`inputBytes` must count bytes.** A string's length is its count of UTF-16 units. Evidence: "é"
  in JSON has a length of 3 and holds 4 bytes.
- **Identical images.** A record's attachments keyed by digest make 2 equal images in one message
  into one. A record needs a list of attachments in block order, as the design's comment says.
  Evidence: the first try at 601 images sent 256.
- **The marker does not tell the model the image is gone.** Evidence: in turn 4 of the live `images`
  row the model said "I can still see all three swatches" when the request held 1.
- **The queue stand-in.** The spike guessed that a queued call's intent and its action are 2
  transactions, and that an action left running becomes `unknown`. Evidence: Q9a-H depends on the
  first guess, and K6-H on the second.
- **`pickStepState` takes "the records after the last step commit".** A turn that ends writes
  `model.turn_ended` in the commit's transaction, so the host's loop needs its own rule for "the
  turn is over", which the design leaves to the task's next state. Evidence: `runTask` in
  `run-host.ts` holds that rule. `[code]`

## Untested

- A real sandbox, nixie's credential broker and the model gateway.
- A ChatGPT plan: the machine held no login for one.
- An `abort` frame, a frame for a request that is not open, and a frame that fails its schema.
- A stale holder: no row ran 2 hosts at once, so the lease check never refused a write.
- Compaction, overflow, a forget, the expiry age, and every opening reason but `first`.
- The restart rule past the third kill, and the model call limit of a task run.
- A signed text block, and any provider but Claude.
- Too many image bytes in one request.
- Any row in parallel with another task.
