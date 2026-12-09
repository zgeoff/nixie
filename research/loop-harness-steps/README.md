# Spike: the loop harness, one step for each model request

This spike builds the shape of the
[loop harness design](../../docs/design/queue/loop-harness/README.md) and kills it at each point.
The host walks the rounds of a turn. A task step sends at most one model request and runs that
answer's tool calls. A new guest process serves each step, and it takes one request frame and gives
one answer frame. The [thin-loop spike](../thin-loop-on-the-log/README.md) ran the same kill points
on a guest that held the whole loop. Find the questions this spike answers in
[GEO-2979](https://linear.app/zgeoff/issue/GEO-2979).

## Question

Do the kill points hold when a task step is one model request and its tool round? Does the prompt
cache hold with a new guest process for each step? Does a turn with tools work on a Claude plan
login when the guest holds only a stand-in? Does a queued action stay one action across a kill and a
repeated call? Do images reach the model through the guest, and what does the cache read after a
batch of old images becomes markers?

## Answer

- Yes, a turn cut once resumes at every point, for a kill of the guest and of the host: 19 rows of
  one kill each ended with one finished answer. This design has no K3, because it stores no partial
  answer, and no K10 for the guest, because no guest runs during a retry delay.
- A kill of the guest repeats no tool at any point. A kill of the host in the middle of a tool round
  leaves each direct call with an "outcome unknown" result, and nixie runs none of them again. The
  scripted model then asked again, so `lookup_a` or `lookup_c` ran twice in each of those 3 rows, by
  the model's choice.
- A queued call never ran twice under the design's rule. With the duplicate check that nixie has
  today, which matches one step, an equal call in the turn's next round queued a second action.
- A request that is cut goes out again once, with a body equal byte for byte to the first. The log
  holds an estimate of its usage, and the estimate matched what the scripted model counted in no
  row.
- A request cut 3 times in a row stops the task, in 2 different ways. 3 kills of the guest fail the
  task on its third step error, and 3 kills of the host hold it for you. Neither reaches the fourth
  interruption that the design names.
- Yes, the cache held with a new process for each step. On `claude-haiku-5-5` a turn read 0, then
  8,046, then 8,338 tokens from the cache, and after a kill of the host 671, then 8,046, then 8,338.
- Yes, a whole turn with tools ran on a Claude plan login behind a local stand-in for the credential
  broker. The guest held `sk-ant-oat-broker-placeholder` and never the token.
- Yes, images reach the model through the guest. After 2 old images became markers, the next request
  read 7,910 tokens from the cache where the request before it had read 8,006, and the request after
  read 8,112.
- The model API refuses a request with 601 images with HTTP 400, and the provider package does not
  report that as an overflow.

## Run it

Run `bun install` at the repo root first, because the host imports nixie's writer by path. Then
install this package on its own, because its pins are younger than the root's minimum release age.
Run from this directory. `bun run.ts` calls no model.

```bash
bun install --minimum-release-age 0
bun run.ts
```

Expect one table line for each of 27 rows, and one file for each row in `runs/`. A row whose host
the driver had to stop ends as `failed`.

To check the stand-in broker with no live request, send the live rows to the scripted model:

```bash
LIVE_UPSTREAM=scripted LIVE_PLAN_TOKEN=fixture bun run-live.ts turn
```

The live rows call a model, 3 or 4 requests each, and read a Claude plan token from
`LIVE_PLAN_TOKEN`. Pass the token in the environment of the command and nowhere else. Name each row:

```bash
LIVE_PLAN_TOKEN=<claude_plan_token> bun run-live.ts turn kill-K9-H kill-K4-G images too-many-images
```

## Results and what is untested

Find every table, the answer to each question of the issue, and each place where the design could
not be built as written in the [results](results.md). No sandbox ran, and no row reached a ChatGPT
plan. See the [untested list](results.md#untested) for the rest.
