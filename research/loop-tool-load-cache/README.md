# Spike: what a tool load costs the prompt cache

The [loop harness guest](../../docs/design/queue/loop-harness/guest.md) sends every tool in its
first request and marks some as deferred. A search tool of nixie's own loads a deferred tool by its
result, and each adapter writes that load in its API's own shape. This spike sends those shapes to
each API and plan login, and reads the cached tokens of the requests after the load. Find the
question in [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979).

## Question

Does each route accept the design's shapes, and how much of the earlier requests does the request
after a load read from the cache? Does the model call the search from the block of deferred names?

## Answer

The spike sent one completed load on each of 3 routes, with one model on each route and effort `low`
requested. Each cache count comes from one request, and every table is in the [results](results.md).

- The OpenAI API and both plan logins accepted the shapes. After the load, the model called the
  loaded tool on each route.
- The request after the search's result read as much from the cache as the control's, which loads
  nothing. The opening's prefix was reused with and without a load.
- The request after the load read 3,181 tokens on the OpenAI API and 5,146 on the Claude plan: every
  token that the requests before it read or wrote. Each request on those 2 routes left 2 to 4 input
  tokens outside the cache. On the Claude plan, the loaded tool's definition was already in the
  opening's tool list, and the load added a reference to it.
- On the ChatGPT plan, which counts the cache in blocks of 128 tokens, that request read 3,072 of
  3,184 input tokens, and the spike did not account for the other 112.
- With the spike's final wording of the block of deferred names, the model called the search first
  in 4 of 4 first requests on the plan logins and 1 of 3 on the OpenAI API. With the product's
  block, which has the same words, and the product's search tool description, it did in 1 of 6 on
  the OpenAI API. Every request held the block.
- One Claude plan response called a tool that no result had loaded, and the API accepted it.
- Each later request matched the request before it in every field and earlier message, once the
  package's cache markers and its trailing effort item were left out.
- The Anthropic API key route did not run. Its adapter sends `x-api-key`, and the plan adapter sends
  the package's plan request shape, so the Claude plan's result does not stand for it.

## Run it

Run `bun install` at the repo root first: the spike runs the loop guest's adapters by path. Run from
this directory. `--dry` sends nothing: a stand-in for the credential broker answers each request
with an error, and the spike makes up the model's answers, so you can read every payload in `runs/`.

```bash
bun --no-env-file run.ts claude-plan --dry
```

The runner requests effort `low` and the provider's default short cache retention. On the OpenAI
API, the package sends a top-level effort of `medium` and a trailing item that requests `low`. On
both Responses routes, the rewritten body sends an empty top-level `tools` array.

Without `--dry`, the command attempts up to 5 requests on one route. A sequence stops early when the
model calls a tool the sequence does not expect, and the command still exits with status 0. The
runner refuses to send past 28 requests in all, as `runs/requests-sent.jsonl` counts them, so
sequences that keep stopping early cannot spend past the spike's budget. Pass each credential only
in the command's environment, so no file in the repo or in `runs/` holds it:

| Route          | Environment                                                                                                                                           |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openai-key`   | `NIXIE_SPIKE_OPENAI_KEY`: an OpenAI API key                                                                                                           |
| `claude-plan`  | `NIXIE_SPIKE_CLAUDE_PLAN_TOKEN`: a Claude plan token                                                                                                  |
| `chatgpt-plan` | `NIXIE_SPIKE_ROUTE_KEY_FILE`, the gateway's route key file, and `NIXIE_SPIKE_GATEWAY_SANDBOX`, a sandbox registered on the gateway's control listener |

```bash
NIXIE_SPIKE_CLAUDE_PLAN_TOKEN=<claude_plan_token> bun --no-env-file run.ts claude-plan
```

The ChatGPT plan route expects the model gateway of `apps/model-gateway` at
`http://127.0.0.1:18081`, or at `NIXIE_SPIKE_GATEWAY_URL`, with a `gpt-6-luna` route and an active
login. Add `--only=control` or `--only=load` to send one sequence, or `--first` for request 1 only.
A run now sends the product's block and search tool description, where the cache counts above came
from the spike's own.
