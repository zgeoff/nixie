# Spike: a thin model loop on the event log

In this spike, one model loop runs in a guest process that keeps nothing. The host builds each model
input from records in `nixie.db`, and stores the assistant's call list, each tool's intent and each
outcome as they happen. The
[pi-durable spike](https://github.com/zgeoff/nixie/tree/add511267613d7a2d691222fb6251bf6f12e9354/research/pi-durable-own-file)
runs the same kill points on the other design. Compare the 2 designs in the
[study](https://github.com/zgeoff/nixie/tree/33576a9100e89494234eba22980515d081650d6c/research/durable-harness-study),
and find this spike's open questions in [GEO-2968](https://linear.app/zgeoff/issue/GEO-2968).

## Question

Does a turn that is cut at any point resume from the records alone, without running a finished tool
call again? Does every process build the same bytes from the same records? Does the provider's
prompt cache hold when each step is a new process, and after a kill? Who settles a tool round that a
kill left open? Does the loop need the loop package?

## Answer

- Yes, a turn cut once resumes: in 17 rows of one kill each, the turn ended with one finished
  answer. In the 2 K11 rows, which cut one request 5 times in a row, the turn failed at the spike's
  restart limit. This design has no K3, and no K10 for the guest.
- A kill of the guest repeats no tool, because the tools run on the host. A kill of the host repeats
  a tool only when its intent is stored and its outcome is not, and only a tool that is safe to
  repeat. The model is told that an unsafe one was interrupted.
- A model request that is cut before its answer is committed goes out again in full. Its tokens are
  paid and not recorded, and the log records which request it was.
- Yes, the bytes are equal. 2 processes built the same input from one log, a longer log kept the
  earlier messages byte for byte, and both held after an erasure. In the 7 rows the check compared,
  a turn's 3 request bodies hashed the same in 1 process, in 3, and across a kill of the host.
- Yes, the cache held. On `claude-haiku-5-5`, each request after the first read everything the
  request before it had sent: 8,043 then 8,327 tokens in 1 process and after a kill of the host, and
  8,047 then 8,406 with a new process per step on a prompt no row had sent. On `gpt-6-luna` through
  the ChatGPT plan it held across a new process per step, and after a kill in 2 samples of 3.
- The host settles an open tool round, before any guest starts.
- No, the loop does not need the loop package. A 60-line loop over the provider package ran 7 of the
  rows, matched the loop package on each, and sent the same bytes in the 2 unkilled ones.

## Run it

Run `bun install` at the repo root first, because the host imports nixie's writer by path. Then run
from this directory. None of these 3 commands calls a model.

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
MODEL_API_KEY=<claude_plan_token> bun run-live.ts anthropic one-process process-per-step process-per-step-fresh kill-K9-H
MODEL_API_KEY=<plan_route_key> bun run-live.ts openai one-process process-per-step kill-K9-H
```

Expect 3 requests for each row, with the cache-read tokens of each. The `openai` rows need a model
gateway with a ChatGPT plan route on `127.0.0.1:18789`. Set one up with the
[plan login runbook](../../docs/runbooks/chatgpt-plan-login.md).

## Results and what is untested

Find every table and the answer to each question of the issue in the [results](results.md). No
sandbox ran, and no scripted kill-point row called a live model. See the
[untested list](results.md#untested) for the rest.
