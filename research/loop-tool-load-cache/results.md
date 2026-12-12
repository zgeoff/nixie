# Results: what a tool load costs the prompt cache

The spike ran on 2026-12-12 against `@earendil-works/pi-ai` 1.8.0, through the loop guest's own
adapters at `a022f60f4`. Each request came from a new guest process. The host stored the records of
each sequence on disk and built each input again from what the disk held. A local stand-in for the
credential broker put the real credential on each request, and wrote the design's tool shapes into
the body the package built. In the design, each adapter writes these shapes itself, in the package's
payload hook inside the guest, as set out in the
[guest's constraints](../../docs/design/queue/loop-harness/guest.md#constraints).

Each route ran one completed load, with one model, and each count below comes from one request.

## The sequences

Each route ran 2 sequences, each with its own nonce in the system prompt and in one tool's
description, so neither read the other's cache. Both nonces have one length.

- **Control:** the opening, then the result of the model's first call as plain text that loads
  nothing. The text is the same whichever tool the model called, so the control's second request
  replays a different first answer from the load's.
- **Load:** the opening, then the search's result with `loads` for `mcp__nixie__tide_read`, then
  that tool's result.

The opening holds a system prompt of about 2,600 tokens and 5 tools: 3 deferred
(`mcp__nixie__mail_send`, `mcp__nixie__calendar_add`, `mcp__nixie__tide_read`) and 2 loaded
(`mcp__nixie__note_read` and the search, `mcp__nixie__tool_search`). The user message asks for the
next high tide at a pier, and ends with the block of deferred names.

The runner requested effort `low` on every request, and left the cache at each provider's default
short retention. The package wrote that effort differently on each route:

- On the OpenAI API, a top-level `reasoning.effort` of `medium` and a trailing
  `configuration_update` item that requests `low`.
- On the ChatGPT plan, a top-level `reasoning.effort` of `low` and no trailing item.
- On the Claude plan, `output_config` with effort `low`, at the top level and again in a trailing
  empty system message.

## Cached tokens

Read is the tokens the API read from the cache. Write is what it reported writing, and the ChatGPT
plan route reports no write. Uncached is the rest of the input.

| Route                           | Request   | Model called              | Uncached | Read  | Write |
| ------------------------------- | --------- | ------------------------- | -------- | ----- | ----- |
| OpenAI API, `gpt-6-luna`        | control 1 | `mcp__nixie__note_read`   | 3        | 0     | 2,918 |
| OpenAI API, `gpt-6-luna`        | control 2 | `mcp__nixie__tool_search` | 3        | 2,918 | 55    |
| OpenAI API, `gpt-6-luna`        | load 1    | `mcp__nixie__tool_search` | 3        | 0     | 2,918 |
| OpenAI API, `gpt-6-luna`        | load 2    | `mcp__nixie__tide_read`   | 3        | 2,918 | 263   |
| OpenAI API, `gpt-6-luna`        | load 3    | text, the right time      | 3        | 3,181 | 63    |
| Claude plan, `claude-haiku-5-5` | control 1 | `mcp__nixie__tool_search` | 4        | 0     | 4,952 |
| Claude plan, `claude-haiku-5-5` | control 2 | `mcp__nixie__tide_read`   | 2        | 4,952 | 81    |
| Claude plan, `claude-haiku-5-5` | load 1    | `mcp__nixie__tool_search` | 4        | 0     | 4,952 |
| Claude plan, `claude-haiku-5-5` | load 2    | `mcp__nixie__tide_read`   | 2        | 4,952 | 194   |
| Claude plan, `claude-haiku-5-5` | load 3    | text, the right time      | 2        | 5,146 | 86    |
| ChatGPT plan, `gpt-6-luna`      | control 1 | `mcp__nixie__tool_search` | 2,921    | 0     | none  |
| ChatGPT plan, `gpt-6-luna`      | control 2 | `mcp__nixie__note_read`   | 169      | 2,816 | none  |
| ChatGPT plan, `gpt-6-luna`      | load 1    | `mcp__nixie__tool_search` | 2,921    | 0     | none  |
| ChatGPT plan, `gpt-6-luna`      | load 2    | `mcp__nixie__tide_read`   | 368      | 2,816 | none  |
| ChatGPT plan, `gpt-6-luna`      | load 3    | text, the right time      | 175      | 3,072 | none  |

The table shows these results on each route:

- **The load is accepted.** No route refused a shape, and in each load 2 the model called the tool
  the search loaded.
- **Request 2 reads the opening with and without a load.** Load 2 read as much as control 2, which
  loads nothing. That is all that request 1 wrote on the OpenAI API and the Claude plan, and 2,816
  of request 1's 2,921 tokens, 22 whole blocks of 128, on the ChatGPT plan. On the first 2 routes,
  every request leaves 2 to 4 input tokens uncached, the first request too.
- **Request 3 reads what request 2 read and wrote.** On the OpenAI API, 3,181 is the 2,918 that load
  2 read plus the 263 it wrote. On the Claude plan, 5,146 is 4,952 plus 194. On this route the
  loaded tool's definition was already in the opening's tool list with `defer_loading: true`, and
  the load added a `tool_reference` block. On the ChatGPT plan, load 2 held 3,184 input tokens, and
  load 3 read 3,072 of them, 24 whole blocks of 128. The other 112 fill no whole block, and the
  spike did not check that the block size is why they were not read.
- **The write differences do not measure the load alone.** Load 2 wrote 113 tokens more than control
  2 on the Claude plan, and 208 more on the OpenAI API. The 2 sequences replayed different first
  answers and different results, so each difference includes the replayed turn as well as the load.

In a by-hand check of the model gateway's log, its count for the ChatGPT plan sandbox matched the
usage of each of its 5 answers.

## Equal bytes

The spike compared each later request with the request before it. It compared every field except the
message list, then each earlier message twice: as sent, and with the package's cache markers
(`cache_control`) removed. It left out the earlier request's trailing effort item, which the package
moves to the end of each request.

| Route        | Requests     | Fields equal | Earlier messages equal as sent | Equal without cache markers |
| ------------ | ------------ | ------------ | ------------------------------ | --------------------------- |
| OpenAI API   | control 1, 2 | yes          | 3 of 3                         | 3 of 3                      |
| OpenAI API   | load 1, 2    | yes          | 3 of 3                         | 3 of 3                      |
| OpenAI API   | load 2, 3    | yes          | 7 of 7                         | 7 of 7                      |
| Claude plan  | control 1, 2 | yes          | 0 of 1                         | 1 of 1                      |
| Claude plan  | load 1, 2    | yes          | 0 of 1                         | 1 of 1                      |
| Claude plan  | load 2, 3    | yes          | 2 of 3                         | 3 of 3                      |
| ChatGPT plan | control 1, 2 | yes          | 3 of 3                         | 3 of 3                      |
| ChatGPT plan | load 1, 2    | yes          | 3 of 3                         | 3 of 3                      |
| ChatGPT plan | load 2, 3    | yes          | 7 of 7                         | 7 of 7                      |

The comparison allows for 2 things the package moves on each request:

- On the Messages API, it puts its cache marker on the last user message, so the marker leaves the
  earlier request's last message in the next one.
- On the OpenAI API and the Messages API, it ends each request with the effort item that
  [the sequences](#the-sequences) list. That item moves to the end of each later request. The
  ChatGPT plan route sends none.

## What the payloads hold

Build each adapter of part 5 to expect these from the package.

- **Messages API, Claude plan:** the tool list is at the top level, in the input's order. The
  package renamed no tool on the plan login, so each `tool_reference` holds the tool's name from the
  input. It puts its cache breakpoint on the last tool of the input, here the search tool, which is
  loaded. It then adds a deferred tool of its own, `__pi_deferred_placeholder__`, after it. It also
  sends the `inline-tools-2026-09-15` beta in `anthropic-beta`. The API took
  `{ "type": "tool_reference", "tool_name": … }` in place of the search result's content.
- **Responses API, both routes:** for `gpt-6-luna`, each saved body holds an empty top-level `tools`
  array. The spike's rewrite writes that field, and the spike saved no body from before the rewrite,
  so build no adapter to expect the field from the package. The package declares every tool in an
  `additional_tools` item at the head of `input`. That item is the tool list at the front, so the
  spike takes each deferred tool out of it. The pair after the search's `function_call_output` used
  the call ID of the search with the suffix `_tool_search`, such as `call_0c88…f26c_tool_search`,
  and both APIs took it. The `tool_search_output` held the definition the package had built for the
  loaded tool, with `defer_loading: true`. No request declared a tool search tool.
- **The ChatGPT plan login** behaved as the OpenAI API did with the same model, through the
  gateway's plan route. The gateway checks only the top-level `tools`, so the pair passed it.

## The block of deferred names

The model called the search in each of the 4 first requests on the 2 plan logins. On the OpenAI API,
`gpt-6-luna` called `mcp__nixie__note_read`, a loaded tool, in 4 of 5 first requests with the
spike's wording, and in 5 of 6 more with the product's, so in 9 of 11 in all.

| Wording                                                                                | OpenAI API: search first | Plan logins: search first |
| -------------------------------------------------------------------------------------- | ------------------------ | ------------------------- |
| "Deferred tools, which you load with mcp__nixie__tool_search before you call them:"    | 0 of 2                   | not sent                  |
| "Deferred tools. You cannot call one of these until mcp__nixie__tool_search loads it:" | 1 of 3                   | 4 of 4                    |

The first wording also had a looser description of the note tool. With the second wording, the note
tool's description says it opens a note you saved earlier. Each first call of the note tool came
with no text. Every request held the block, so the spike does not show what the block alone changes.

The spike then took the block and the search tool's name and description from the product, at
`34adcb9af`, and kept its own note tool. The product's block has the second wording, word for word.
The product's search description adds that a call of a tool no search has loaded fails:

> Finds deferred tools by what they do, and loads them so you can call them. Returns the names of
> the tools it loaded, best match first, and from then on you call each one as any other tool. Call
> it before you call any tool in the list of deferred tools at the end of the first message, because
> a call of a tool no search has loaded fails. A search that matches nothing loads nothing, so
> search again with other words.

On the OpenAI API, with `gpt-6-luna` and effort `low`, the spike sent 6 first requests and nothing
after them, 2 at a time, one each for the control and the load. The 2 sequences send the same first
request apart from a nonce, so the columns are 2 samples of one request:

| Pair | Control 1: first call     | Load 1: first call      |
| ---- | ------------------------- | ----------------------- |
| 1    | `mcp__nixie__note_read`   | `mcp__nixie__note_read` |
| 2    | `mcp__nixie__tool_search` | `mcp__nixie__note_read` |
| 3    | `mcp__nixie__note_read`   | `mcp__nixie__note_read` |

The model called the search first in 1 of 6, and the note tool first in 5 of 6, each time with no
text. The spike sent no request with the product's wording on the plan logins.

The model also called a deferred tool that no result had loaded. In the Claude plan's control 2,
after a result that loaded nothing, `claude-haiku-5-5` called `mcp__nixie__tide_read`, and the API
accepted the call. That one response is enough reason for the host to refuse such a call on that
route.

## Requests

The spike sent 24 live requests of the 28 it may spend. On the OpenAI API, 3 sequences stopped after
their first request, because the model called the note tool and the spike then expected the search.
The control now answers whichever tool the model calls first, with the same text, and its third try
sent both requests. With the product's wording, the spike ran 6 more sequences with `--first`, which
stops each after request 1 whichever tool the model called. So of the 9 below, 3 stopped on an
unexpected call and 6 by the flag.

| Route        | Requests | Sequences                                         |
| ------------ | -------- | ------------------------------------------------- |
| OpenAI API   | 14       | 9 that stopped after request 1, 1 load, 1 control |
| Claude plan  | 5        | 1 control, 1 load                                 |
| ChatGPT plan | 5        | 1 control, 1 load                                 |

## What tool search must do

Tool search is part 5 of the [loop harness](../../docs/design/queue/loop-harness/README.md), and its
rules are in the [guest's constraints](../../docs/design/queue/loop-harness/guest.md#constraints).
On the 3 routes that ran, follow these rules as well. The Anthropic API key route stays open in
[GEO-2979](https://linear.app/zgeoff/issue/GEO-2979).

- On the Responses API, take each deferred tool out of the package's `additional_tools` item as well
  as the top-level `tools`. For `gpt-6-luna`, the item holds every tool, and the top-level `tools`
  is empty.
- On the Messages API, expect the package's own deferred placeholder after the last tool, and keep a
  loaded tool last among the input's tools, where the package puts its cache breakpoint.
- Measure the wording of the block of deferred names, and the loaded tools' descriptions, on the
  OpenAI API before tool search ships there. With the spike's final wording, `gpt-6-luna` called the
  search in 1 of 3 first requests, and with the product's wording in 1 of 6.
- Refuse a call of a deferred tool that no result has loaded. One Claude plan response called such a
  tool, and the API accepted it.

## Untested

- The Anthropic API key route. Its adapter sends `x-api-key`, and the plan adapter sends the
  package's plan request shape, so the Claude plan's result does not stand for it.
- nixie's credential broker and a real sandbox. A local stand-in put each credential on the request.
- A load on any model but `gpt-6-luna` and `claude-haiku-5-5`, any effort but `low`, the 1-hour
  cache, a search that loads 2 or more tools, a search that finds nothing, and a compaction after a
  load.
- More than one completed load on each route. Each cached-token count is from one request.
