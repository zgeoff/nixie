# Results: what a tool load costs the prompt cache

The spike ran on 2026-12-12 against `@earendil-works/pi-ai` 1.8.0, through the loop guest's own
adapters at `a022f60f4`. Each request came from a new guest process. The host stored the records of
each sequence on disk and built each input again from what the disk held. A local stand-in for the
credential broker put the real credential on each request, and wrote the design's tool shapes into
the body the package built. The payload hook of the 5c pull request does that in the guest.

## The sequences

Each route ran 2 sequences, each with its own nonce in the system prompt and in one tool's
description, so neither read the other's cache. Both nonces have one length, so both sequences send
the same number of tokens.

- **Control:** the opening, then the result of the model's first call as plain text that loads
  nothing.
- **Load:** the opening, then the search's result with `loads` for `mcp__nixie__tide_read`, then
  that tool's result.

The opening holds a system prompt of about 2,600 tokens and 5 tools: 3 deferred
(`mcp__nixie__mail_send`, `mcp__nixie__calendar_add`, `mcp__nixie__tide_read`) and 2 loaded
(`mcp__nixie__note_read` and the search, `mcp__nixie__tool_search`). The user message asks for the
next high tide at a pier, and ends with the block of deferred names. Every request used effort `low`
and the 5-minute cache.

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

What the table shows on each route:

- **The load is accepted.** No route refused a shape, and in each load 2 the model called the tool
  the search loaded.
- **Request 2 reads request 1.** Load 2 read as much as control 2, which loads nothing: all that
  request 1 wrote on the OpenAI API and the Claude plan, and the 22 whole 128-token blocks of its
  2,921 tokens on the ChatGPT plan. On the first 2 routes, every request leaves 2 to 4 input tokens
  uncached, the first request too.
- **Request 3 reads request 2, the load included.** On the OpenAI API, 3,181 is the 2,918 that load
  2 read plus the 263 it wrote. On the Claude plan, 5,146 is 4,952 plus 194. On the ChatGPT plan,
  load 2 held 3,184 input tokens, and 3,072 is all 24 of its whole blocks.
- **The load costs only its own tokens.** On the Claude plan, load 2 wrote 113 tokens more than
  control 2, about the size of the loaded definition. On the OpenAI API it wrote 208 more.

The model gateway's own count for the ChatGPT plan sandbox matched the usage of each of its 5
answers.

## Equal bytes

The spike compared each later request with the one before it: every field except the message list,
then each earlier message.

| Route        | Requests  | Fields equal | Earlier messages equal as sent | Equal without cache markers |
| ------------ | --------- | ------------ | ------------------------------ | --------------------------- |
| OpenAI API   | load 1, 2 | yes          | 3 of 3                         | 3 of 3                      |
| OpenAI API   | load 2, 3 | yes          | 7 of 7                         | 7 of 7                      |
| Claude plan  | load 1, 2 | yes          | 0 of 1                         | 1 of 1                      |
| Claude plan  | load 2, 3 | yes          | 2 of 3                         | 3 of 3                      |
| ChatGPT plan | load 1, 2 | yes          | 3 of 3                         | 3 of 3                      |
| ChatGPT plan | load 2, 3 | yes          | 7 of 7                         | 7 of 7                      |

The package moves 2 things on each request, and neither touches the cached prefix:

- On the Messages API, it puts its cache marker on the last user message, so the marker leaves the
  earlier request's last message in the next one.
- On the OpenAI API and the Messages API, it ends each request with the effort: a
  `configuration_update` item, or an empty system message with `output_config`. That item moves to
  the end of each later request. The ChatGPT plan route sends none, because the plan refuses it. The
  comparison leaves the earlier request's copy out.

## What the payloads hold

These answer the plan's checks of each adapter's payload.

- **Messages API, Claude plan:** the tool list is at the top level, in the input's order. The
  package renamed no tool on the plan login, so each `tool_reference` holds the tool's name from the
  input. It puts its cache breakpoint on the last tool of the input, here the search tool, which is
  loaded. It then adds a deferred tool of its own, `__pi_deferred_placeholder__`, after it. It also
  sends the `inline-tools-2026-09-15` beta in `anthropic-beta`. The API took
  `{ "type": "tool_reference", "tool_name": … }` in place of the search result's content.
- **Responses API, both routes:** for `gpt-6-luna`, the package sends no top-level `tools`. It
  declares every tool in an `additional_tools` item at the head of `input`. That item is the tool
  list at the front, so the hook takes each deferred tool out of it. The pair after the search's
  `function_call_output` used the call ID of the search with the suffix `_tool_search`, such as
  `call_0c88…f26c_tool_search`, and both APIs took it. The `tool_search_output` held the definition
  the package had built for the loaded tool, with `defer_loading: true`. No request declared a tool
  search tool.
- **The ChatGPT plan login** behaved as the OpenAI API did with the same model, through the
  gateway's plan route. The gateway checks only the top-level `tools`, so the pair passed it.

## The block of deferred names

The model read the block and called the search in each first request on both plan logins. On the
OpenAI API, `gpt-6-luna` called `mcp__nixie__note_read`, a loaded tool, in 4 of 5 first requests.

| Wording                                                                                | OpenAI API: search first | Plan logins: search first |
| -------------------------------------------------------------------------------------- | ------------------------ | ------------------------- |
| "Deferred tools, which you load with mcp__nixie__tool_search before you call them:"    | 0 of 2                   | not sent                  |
| "Deferred tools. You cannot call one of these until mcp__nixie__tool_search loads it:" | 1 of 3                   | 4 of 4                    |

The first wording also had a looser description of the note tool. With the second wording, the note
tool's description says it opens a note you saved earlier. Each first call of the note tool came
with no text.

The model also called a deferred tool that no result had loaded. In the Claude plan's control 2,
after a result that loaded nothing, `claude-haiku-5-5` called `mcp__nixie__tide_read`, and the API
accepted the call. The API does not stop a call of an unloaded tool, so nixie must refuse it.

## Requests

The spike sent 18 live requests of the 28 it may spend. On the OpenAI API, 3 sequences stopped after
their first request, because the model called the note tool and the spike then expected the search.
The control now answers whichever tool the model calls first, with the same text, and its third try
sent both requests.

| Route        | Requests | Sequences                                         |
| ------------ | -------- | ------------------------------------------------- |
| OpenAI API   | 8        | 3 that stopped after request 1, 1 load, 1 control |
| Claude plan  | 5        | 1 control, 1 load                                 |
| ChatGPT plan | 5        | 1 control, 1 load                                 |

## What follows for part 5

Every route that ran accepted the shapes and kept the cache, so the plan's row "build 5b to 5d as
written" applies, with these changes:

- **5c, the Responses adapters:** take each deferred tool out of the package's `additional_tools`
  item as well as the top-level `tools`. For `gpt-6-luna` the item holds the whole list.
- **5c, the Messages adapters:** expect the package's own deferred placeholder after the last tool,
  and keep a loaded tool last among the input's tools, where the breakpoint sits.
- **5d, the block of deferred names:** on the OpenAI API, `gpt-6-luna` often skipped the search for
  a loaded tool. Measure the block's wording and the loaded tools' descriptions on that route before
  5d merges. The plan's row for a model that never calls the search applies to that route alone.
- **5d, the refusal of an unloaded call:** the Claude plan model called a tool no result had loaded,
  and the API accepted it. The refusal in `runCall` is the only guard.

## Untested

- The Anthropic API key route, for want of an Anthropic API key. Both Claude routes send the
  Messages adapter's payload to one API, and the plan row stands for it.
- nixie's credential broker and a real sandbox. A local stand-in put each credential on the request.
- A load on any model but `gpt-6-luna` and `claude-haiku-5-5`, the 1-hour cache, a search that loads
  2 or more tools, a search that finds nothing, and a compaction after a load.
- More than one run of each sequence. Each cached-token count is from one request.
