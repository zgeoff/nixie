# Spike: a thin model loop on the event log

This spike runs one model loop in a guest process that keeps nothing. The host builds each model
input from records in `nixie.db`, and stores the assistant's call list, each tool's intent and each
outcome as they happen. Read its answers beside the other design's when you choose the one harness
that replaces nixie's 2 ([GEO-2968](https://linear.app/zgeoff/issue/GEO-2968)).

## Question

Does a turn that is cut at any point resume from the records alone, without running a finished tool
call again? Does every process build the same bytes from the same records? Does the provider's
prompt cache hold when each step is a new process, and after a kill? Who settles a tool round that a
kill left open? Does the loop need the loop package?

## Answer

- Yes, the turn resumes. In 20 rows that kill the guest or the host at 9 points, every turn ended
  with one finished answer, except the row that kills the same request 5 times, which failed at the
  spike's restart limit.
- A kill of the guest repeats no tool, because the tools run on the host. A kill of the host repeats
  a tool only when its intent is stored and its outcome is not, and only a tool that is safe to
  repeat. The model is told that an unsafe one was interrupted.
- A model request that is cut before its answer is committed goes out again in full. Its tokens are
  paid and not recorded, and the log knows which request it was.
- Yes, the bytes are equal. 2 processes built the same input from one log, a longer log kept the
  earlier bytes as its start, and both held after an erasure. The 3 request bodies of a turn were
  byte for byte the same in 1 process, in 3 processes, and across a kill of the host.
- Yes, the cache held. On `claude-haiku-5-5`, each request after the first read everything the
  request before it had sent: 8,043 then 8,327 tokens, in 1 process, in a new process per step, and
  after a kill of the host. On `gpt-6-luna` through the ChatGPT plan it held across a new process
  per step, and after a kill in 2 samples of 3.
- The host settles an open tool round, before any guest starts.
- No, the loop does not need the loop package. A loop of about 60 lines over the provider package
  passed the same rows and sent the same bytes. The [verdict](results.md#verdict) lists what a
  design still has to settle.

## Run it

Run `bun install` at the repo root first, because the host imports nixie's writer by path. Then run
from this directory. The first 2 commands call no model.

```bash
bun install
bun run.ts
bun check-builder.ts
```

Expect one line of JSON for each of 39 rows, and the table in `runs/table.md`. Then expect the
builder's checks, each `true`.

The live rows call a model, and read its key from `MODEL_API_KEY`. Pass the key in the environment
of the command and nowhere else. Name the provider, then each row:

```bash
MODEL_API_KEY=<claude_plan_token> bun run-live.ts anthropic one-process process-per-step kill-K9-H
MODEL_API_KEY=<plan_route_key> bun run-live.ts openai one-process process-per-step kill-K9-H
```

Expect 3 requests for each row, with the cache-read tokens of each. The `openai` rows need a model
gateway with a ChatGPT plan route on `127.0.0.1:18789`, as the
[plan login runbook](../../docs/runbooks/chatgpt-plan-login.md) sets one up.

## Results

Find every table and the answer to each question of the issue in the [results](results.md).

## Untested

No sandbox ran, and no kill row called a live model. The [results](results.md#untested) list the
rest.
