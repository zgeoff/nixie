# Spike: what a tool load costs the prompt cache

The [loop harness guest](../../docs/design/queue/loop-harness/guest.md) sends every tool in its
first request and marks some as deferred. A search tool of nixie's own loads a deferred tool by its
result, and each adapter writes that load in its API's own shape. This spike sends those shapes to
each API and plan login, and reads the cached tokens of the requests after the load. Find the
question in [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979).

## Question

Does each route accept the design's shapes, and does the request after a load read the whole earlier
request from the cache, the load included? Does the model call the search from the block of deferred
names?

## Answer

- Yes, every route that ran accepted the shapes and kept the cache. On each route, the request after
  the search's result read from the cache all that the first request cached. The request after that
  read all that the second one read or wrote, the loaded tool's definition included.
- OpenAI API, `gpt-6-luna`: the requests of the load read 0, 2,918 and 3,181 tokens from the cache.
  3,181 is the 2,918 the second request read plus the 263 it wrote.
- Claude plan login, `claude-haiku-5-5`: they read 0, 4,952 and 5,146 tokens. 5,146 is the 4,952 the
  second request read plus the 194 it wrote.
- On both routes, each request also left 2 to 4 input tokens uncached, the first request too.
- ChatGPT plan login, `gpt-6-luna`, through a local model gateway: they read 0, 2,816 and 3,072
  tokens. This route counts the cache in blocks of 128 tokens, and 3,072 is the most blocks the
  second request's 3,184 tokens hold.
- A request with no load reads the same as the one with the load: the control's second request read
  2,918, 4,952 and 2,816 tokens on the 3 routes.
- The model called the search from the name block on both plan logins, in 4 of 4 first requests. On
  the OpenAI API, `gpt-6-luna` called the loaded note tool instead in 4 of 5 first requests, 2 of
  them with the first wording of the block.
- Each later request repeated the earlier request's bytes, built again from the stored records in a
  new guest process. Only the package's cache markers and its trailing effort item moved.
- The Anthropic API key row did not run. Both Claude routes send one adapter's payload to one API,
  and the plan row stands for it.

## Run it

Run `bun install` at the repo root first: the spike runs the loop guest's adapters by path. Run from
this directory. `--dry` sends nothing: a stand-in for the credential broker answers each request
with an error, and the spike makes up the model's answers, so you can read every payload in `runs/`.

```bash
bun --no-env-file run.ts claude-plan --dry
```

A live run sends 5 requests on one route, and refuses to send past 28 requests in all, as
`runs/requests-sent.jsonl` counts them. Pass each credential in the environment of the command and
nowhere else:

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
login. Add `--only=control` or `--only=load` to send one sequence again.

## Results and what is untested

Find every table, what each result changes for the later parts, and what the spike did not test in
the [results](results.md).
