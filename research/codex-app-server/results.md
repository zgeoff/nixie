# Spike results: a nixie turn through `codex app-server`

This spike drives nixie-shaped turns through `codex app-server` over stdio JSON-RPC, against a mock
MCP server named `nixie` and a local stand-in for the model gateway. This report gives the methods
and notifications a Codex guest uses, and the harness capabilities that guest can declare. Every
answer below ends each fact with its source: [measured] for a fact this spike ran and saw, [read in
the code] for a fact read in Codex's generated protocol or in this repo, and [from a record] for a
fact an earlier doc or spike holds.

## Setup

| Component    | Version                                         |
| ------------ | ----------------------------------------------- |
| Codex CLI    | `codex-cli 0.166.0`; `run.ts` refuses any other |
| Bun          | 1.4.3                                           |
| Model        | `gpt-6-luna`, reasoning effort `low`            |
| Model API    | OpenAI Responses API, through `/v1/responses`   |
| MCP protocol | `2025-06-18`, as Codex's client offered it      |

[`run.ts`](run.ts) gives each Codex process its own `CODEX_HOME`, `HOME` and working directory under
`.state/`, which git ignores, with a read-only sandbox and the clean config of the
[model-eval spike](../model-eval/codex-converse.ts). The config points a custom model provider at
[`start-count-proxy.ts`](start-count-proxy.ts), which forwards HTTP to the OpenAI API and refuses a
websocket upgrade with 426. [`start-tool-server.ts`](start-tool-server.ts) serves one tool,
`find_note`, and logs each JSON-RPC message before the MCP SDK parses it. A `find_note` call for the
topic `slow` waits 8 seconds, so the script can steer or interrupt while the call is open.

The script makes 3 app-server processes in turn:

1. The first process starts a thread and runs 5 turns: 2 tool calls, a structured reply, a steer, an
   interrupt and an image. It then compacts the thread.
2. The second process resumes that thread by its ID, and forks it after its first turn.
3. The third process sets `supports_websockets = true` on the provider and runs 1 turn.

The logs in [`runs/luna-low/`](runs/luna-low/) hold every message in both directions, with the state
path, home path, host name and MCP token replaced by placeholders. The 14 model calls read 43,483
input tokens, 30,606 of them from the cache, and wrote 629 output tokens [measured]. Run each
command below from `runs/luna-low/`, except those in [a ChatGPT plan login](#a-chatgpt-plan-login).

## Method and parameter names

Decision it informs: the requests and fields the Codex guest sends for a turn.

The client sends `initialize` with `clientInfo` and `capabilities`, then the notification
`initialized` [measured]. The table gives the requests a nixie turn uses, from
`codex app-server generate-ts --out <dir>` [read in the code]. Each row except `thread/revert`
answered without an error in the first or second process [measured].

| Request                | Parameters a turn uses                              | Result                   |
| ---------------------- | --------------------------------------------------- | ------------------------ |
| `thread/start`         | `model`, `cwd`, `baseInstructions`                  | `thread.id`              |
| `turn/start`           | `threadId`, `input`, and `outputSchema` when needed | `turn.id`                |
| `turn/steer`           | `threadId`, `expectedTurnId`, `input`               | none read                |
| `turn/interrupt`       | `threadId`, `turnId`                                | none read                |
| `thread/resume`        | `threadId`                                          | `thread`                 |
| `thread/fork`          | `threadId`, `lastTurnId`                            | `thread.id`, a new ID    |
| `thread/compact/start` | `threadId`                                          | none read                |
| `thread/revert`        | `threadId`, `beforeTurnId`                          | not called by this spike |

`input` is a list of `UserInput` items: `{ type: 'text', text, text_elements: [] }`, or
`{ type: 'localImage', path }` for an image file [read in the code]. A turn ends with the
notification `turn/completed`, whose `turn.status` is `completed`, `interrupted`, `failed` or
`inProgress` [read in the code]. The reply text arrives in `item/completed` notifications whose
`item.type` is `agentMessage` [measured].

Compaction runs as a turn of its own: the first process saw 6 `turn/started` notifications for 5
turns and a compaction, and the compaction ended with an `item/completed` of type
`contextCompaction` [measured]. The protocol defines a `thread/compacted` notification, but no
process sent one [measured].

```bash
jq '[.[] | select(.method == "turn/started")] | length' rpc-first-process.json
jq -c '[.[] | select(.method) | .method] | map(select(. == "thread/compacted")) | length' rpc-*.json
```

```text
6
0
0
0
```

## Usage for each model call

Decision it informs: whether the Codex guest can send a `call` frame for each model API call, and
how it fills `modelCallUsageSchema`.

`thread/tokenUsage/updated` arrives once for each model call, and its `tokenUsage.last` equals the
usage that the model API's `response.completed` event held for that call [measured]. Each turn
except the compaction saw as many of these notifications for its own `turnId` as the proxy saw model
requests [measured]. The websocket turn counts 2 proxy requests for 1 model call, because 1 of them
is the refused upgrade [measured].

Codex also sends the notification when no model call happened: once after `thread/resume`, once
after `thread/fork`, and twice around the compaction's own call [measured]. The resume and fork
replays arrive before the new turn's `turn/started`, with the `turnId` of the thread's first turn,
which the second process never started [measured]. The 2 compaction extras keep the compaction's
`turnId`, and their `tokenUsage.total` doesn't grow by `tokenUsage.last` [measured].

A guest that counts a call only when both of these hold gets the proxy's 14 usages, and no others
[measured]:

1. The event's `turnId` names a turn that this process saw in `turn/started`.
2. `total.totalTokens` grows by exactly `last.totalTokens` over the thread's previous event.

A thread with a single call has its `total` equal to its `last`, as the websocket thread's only
event shows [measured]. A replay of such a thread would pass the second condition, so the first
condition is the one that drops it [guess: no step replayed a one-call thread; a resume of the
websocket thread would settle it].

```bash
for f in rpc-first-process.json rpc-second-process.json rpc-websocket-process.json; do
  jq -c 'reduce (.[] | select(.from == "server" and .method != null)) as $m
    ({started: {}, seen: {}, calls: []};
     if $m.method == "turn/started" then .started[$m.params.turn.id] = true
     elif $m.method == "thread/tokenUsage/updated" then
       ($m.params.tokenUsage) as $u
       | (if .started[$m.params.turnId]
            and $u.total.totalTokens - (.seen[$m.params.threadId] // 0) == $u.last.totalTokens
          then .calls += [$u.last.totalTokens] else . end)
       | .seen[$m.params.threadId] = $u.total.totalTokens
     else . end) | .calls[]' "$f"
done | jq -s -c sort
jq -c '[.[] | select(.usage) | .usage.total_tokens] | sort' proxy.json
```

```text
[2763,2792,2932,3026,3090,3111,3114,3124,3170,3234,3267,3285,3433,3771]
[2763,2792,2932,3026,3090,3111,3114,3124,3170,3234,3267,3285,3433,3771]
```

```bash
jq -c '.[] | {step, tokenUsageEvents, rawResponseEvents, proxyCalls}' turns.json
```

```text
{"step":"tool turn","tokenUsageEvents":3,"rawResponseEvents":0,"proxyCalls":3}
{"step":"structured output","tokenUsageEvents":1,"rawResponseEvents":0,"proxyCalls":1}
{"step":"steer","tokenUsageEvents":3,"rawResponseEvents":0,"proxyCalls":3}
{"step":"interrupt","tokenUsageEvents":1,"rawResponseEvents":0,"proxyCalls":1}
{"step":"image","tokenUsageEvents":1,"rawResponseEvents":0,"proxyCalls":1}
{"step":"compaction","tokenUsageEvents":3,"rawResponseEvents":0,"proxyCalls":1}
{"step":"resume in a new process","tokenUsageEvents":2,"rawResponseEvents":0,"proxyCalls":2}
{"step":"fork after the first turn","tokenUsageEvents":1,"rawResponseEvents":0,"proxyCalls":1}
{"step":"supports_websockets = true","tokenUsageEvents":1,"rawResponseEvents":0,"proxyCalls":2}
```

The first 3 calls, as Codex reported them and as the proxy read them:

```bash
jq -c '[.[] | select(.method == "thread/tokenUsage/updated") | .params.tokenUsage.last][0:3][]' rpc-first-process.json
jq -c '[.[] | select(.usage) | .usage][0:3][]' proxy.json
```

```text
{"totalTokens":2792,"inputTokens":2767,"cachedInputTokens":0,"cacheWriteInputTokens":2764,"outputTokens":25,"reasoningOutputTokens":0}
{"totalTokens":2932,"inputTokens":2884,"cachedInputTokens":2764,"cacheWriteInputTokens":117,"outputTokens":48,"reasoningOutputTokens":0}
{"totalTokens":3026,"inputTokens":3000,"cachedInputTokens":2881,"cacheWriteInputTokens":116,"outputTokens":26,"reasoningOutputTokens":0}
{"input_tokens":2767,"input_tokens_details":{"cache_write_tokens":2764,"cached_tokens":0},"output_tokens":25,"output_tokens_details":{"reasoning_tokens":0},"total_tokens":2792}
{"input_tokens":2884,"input_tokens_details":{"cache_write_tokens":117,"cached_tokens":2764},"output_tokens":48,"output_tokens_details":{"reasoning_tokens":0},"total_tokens":2932}
{"input_tokens":3000,"input_tokens_details":{"cache_write_tokens":116,"cached_tokens":2881},"output_tokens":26,"output_tokens_details":{"reasoning_tokens":0},"total_tokens":3026}
```

`inputTokens` counts the cached and the cache-written tokens too: in each call above,
`inputTokens - cachedInputTokens - cacheWriteInputTokens` is 3 [measured]. The usage maps to
`modelCallUsageSchema` like this:

| `modelCallUsageSchema` field | From `tokenUsage.last`                                     |
| ---------------------------- | ---------------------------------------------------------- |
| `uncachedInputTokens`        | `inputTokens - cachedInputTokens - cacheWriteInputTokens`  |
| `cacheReadTokens`            | `cachedInputTokens`                                        |
| `cacheWrite5mTokens`         | `cacheWriteInputTokens`, or 0: the API reports no lifetime |
| `cacheWrite1hTokens`         | 0, or `cacheWriteInputTokens`, by the same choice          |
| `outputTokens`               | `outputTokens`                                             |
| `reasoningTokens`            | `reasoningOutputTokens`                                    |

The protocol also defines `rawResponse/completed`, documented as an internal notification with the
usage of one Responses API completion [read in the code]. No process sent one, though `initialize`
set `experimentalApi: true` [measured]. `thread/tokenUsage/updated` also carries
`tokenUsage.modelContextWindow`, which was 258400 on every call [measured].

## The tool-call ID in `_meta`

Decision it informs: the descriptor's `toolUseMetaKey` for Codex.

Codex sends `_meta.callId` on every MCP `tools/call`, and it equals the `id` of the `mcpToolCall`
item that app-server reports for that call [measured]. `_meta.itemId` is the model's own call item,
and the 2 calls of the tool turn shared one, so it identifies no single call [measured]. That turn
ran with the bundled catalog entry, which wraps MCP tools in one script tool call. With the guest's
catalog entry, each call gets its own `itemId`, as
[one `_meta.itemId` for each call](#one-_metaitemid-for-each-call) shows.

```bash
jq -c '.[] | .body | select(.method == "tools/call") | {callId: .params._meta.callId, itemId: .params._meta.itemId}' mcp.json
jq -c '.[] | select(.method == "item/started" and .params.item.type == "mcpToolCall") | .params.item.id' rpc-first-process.json
```

```text
{"callId":"exec-be9ae149-380b-44b4-ae5e-789942992aed","itemId":"ctc_090a8b3c2535a33f016aeb0076727887d085dd11032d108eea"}
{"callId":"exec-596ed792-7f52-42ab-8f62-c8d0c0c4dda1","itemId":"ctc_090a8b3c2535a33f016aeb0076727887d085dd11032d108eea"}
{"callId":"exec-15154488-0da1-4a4d-91dc-958b0fec2f50","itemId":"ctc_090a8b3c2535a33f016aeb007ba4f487d092c777adabce4bd5"}
{"callId":"exec-75cc0b6b-b215-459c-9075-7a2b04523956","itemId":"ctc_090a8b3c2535a33f016aeb0085fd9087d0b0aafdc0f6cb22c9"}
"exec-be9ae149-380b-44b4-ae5e-789942992aed"
"exec-596ed792-7f52-42ab-8f62-c8d0c0c4dda1"
"exec-15154488-0da1-4a4d-91dc-958b0fec2f50"
"exec-75cc0b6b-b215-459c-9075-7a2b04523956"
```

The same `_meta` holds `x-codex-turn-metadata`: the thread, turn, model and sandbox mode, and for
each workspace its path, and the git remote URLs and last commit of the repo around it [measured].
With the working directory inside a clone, the MCP server got the clone's path, its `origin` URL and
its commit hash [measured, in a pass whose logs held local paths and are not kept]. `run.ts` runs
`git init` in its working directory, so the kept logs show only
`{"<state>/work":{"has_changes":false}}` [measured].

## A websocket the model gateway can't read

Decision it informs: the provider config the Codex guest writes, so every model call passes the
model gateway as HTTP.

With `supports_websockets = false` on the custom provider, Codex sent every model call as an HTTP
`POST /v1/responses` [measured]. With `supports_websockets = true`, Codex first asked for a
websocket upgrade on `/v1/responses`, and after the proxy's 426 it sent the call as an HTTP POST
[measured]. The real model gateway forwards HTTP only
([the model gateway](../../docs/architecture/policy/model-gateway.md)) [from a record].

```bash
jq -c '.[] | {path, upgrade, status}' proxy.json | sort | uniq -c
```

```text
      1 {"path":"/v1/responses","upgrade":"websocket","status":426}
     14 {"path":"/v1/responses","upgrade":null,"status":200}
```

## The config keys

Decision it informs: the `config.toml` the Codex guest writes.

`codex app-server --strict-config --print-startup-config` refuses `tool_output_token_limit` under
`[mcp_servers.nixie]`, with
``unknown configuration field `mcp_servers.nixie.tool_output_token_limit` `` [measured]. It accepts
the key at the top level, and it accepts `url`, `bearer_token_env_var`, `required` and
`default_tools_approval_mode = "approve"` under `[mcp_servers.nixie]` [measured]. The MCP server
received each request with an `authorization` header, from `bearer_token_env_var` [measured].

## Resume and fork at a chosen turn

Decision it informs: whether the `codex` entry can declare `resume` and `resume-at-entry`.

`thread/fork` cuts a thread at a chosen turn: `lastTurnId` keeps that turn and drops every later
one, and the fork gets a new thread ID [read in the code]. The second process forked the first
thread after its first turn, and asked for every message it had sent. The reply held only the first
turn's message and the new one, though the first thread had 5 turns and a compaction [measured].

`thread/resume` takes no turn to cut at: it loads the whole thread by `threadId`, or from a
`history` or a `path` [read in the code]. The resumed thread, compacted at the end of the first
process, still named the 3 topics that the first process had looked up [measured]. `thread/revert`
with `beforeTurnId` rewrites a thread's stored history to the turns before that one [read in the
code], and no process called it.

```bash
jq -c '.[] | select(.from == "client" and (.method == "thread/resume" or .method == "thread/fork")) | {method, keys: (.params | keys)}' rpc-second-process.json
jq -c '.[] | select(.step | test("resume|fork")) | {step, reply}' turns.json
```

```text
{"method":"thread/resume","keys":["model","threadId"]}
{"method":"thread/fork","keys":["lastTurnId","model","threadId"]}
{"step":"resume in a new process","reply":"garden, boat, slow"}
{"step":"fork after the first turn","reply":"Find the notes on garden and on boat, then give me both in one sentence.\nList every message I have sent you in this conversation, word for word, one per line."}
```

## A ChatGPT plan login

Decision it informs: how the plan login of [GEO-2238](https://linear.app/zgeoff/issue/GEO-2238)
hands Codex its token, and whether a placeholder `auth.json` keeps the CLI from refreshing it.

[`probe-plan-login.ts`](probe-plan-login.ts) runs 6 cases against a local TLS mock of the ChatGPT
backend and the token endpoint, so it needs no account and sends nothing to OpenAI. The mock answers
the model request with a short reply, or with 401 while a case's failures remain, and refuses every
refresh grant with 401. Codex reaches the mock through `chatgpt_base_url`,
`CODEX_REFRESH_TOKEN_URL_OVERRIDE` and `CODEX_CA_CERTIFICATE`. Each managed case writes a
placeholder `auth.json` whose tokens are unsigned JWTs. The external case writes none, and logs in
with `account/login/start` and `type: 'chatgptAuthTokens'`.

Run each command in this section from `research/codex-app-server/`, not from `runs/luna-low/`.

```bash
timeout 600 bun probe-plan-login.ts
jq -c '.[] | {name, turn: .turn.status, modelBearers, refreshGrants, refreshServerRequests, authFileChanged}' runs/plan-login/probe.json
```

```text
{"name":"managed, fresh","turn":"completed","modelBearers":["200 placeholder"],"refreshGrants":[],"refreshServerRequests":[],"authFileChanged":false}
{"name":"managed, last refresh 30 days ago","turn":"completed","modelBearers":["200 placeholder"],"refreshGrants":[],"refreshServerRequests":[],"authFileChanged":false}
{"name":"managed, access token expired","turn":"completed","modelBearers":["200 placeholder"],"refreshGrants":["refresh_token","refresh_token"],"refreshServerRequests":[],"authFileChanged":false}
{"name":"managed, model answers 401 once","turn":"completed","modelBearers":["401 placeholder","200 placeholder"],"refreshGrants":[],"refreshServerRequests":[],"authFileChanged":false}
{"name":"managed, model answers 401 twice","turn":"failed","modelBearers":["401 placeholder","401 placeholder"],"refreshGrants":["refresh_token"],"refreshServerRequests":[],"authFileChanged":false}
{"name":"external, model answers 401 once","turn":"completed","modelBearers":["401 login","200 from-client"],"refreshGrants":[],"refreshServerRequests":[{"reason":"unauthorized","previousAccountId":"acct-placeholder"}],"authFileChanged":false}
```

In its own (managed) mode, the CLI refreshes the token in `auth.json` itself in 2 cases:

- The access token's `exp` is 5 minutes away or less. Codex reads `exp` first, and falls back to a
  `last_refresh` older than 8 days only when the token has no readable `exp`
  ([`manager.rs`](https://github.com/openai/codex/blob/rust-v0.166.0/codex-rs/login/src/auth/manager.rs))
  [read in the code]. The expired case sent 2 refresh grants, and the 30-day case sent none, because
  its `exp` was an hour ahead [measured].
- The model API answers 401 twice in a row. Codex retries once with the same token, then sends a
  refresh grant, and fails the turn with
  `Your access token could not be refreshed. Please log out and sign in again.` when the grant fails
  [measured].

A placeholder `auth.json` therefore stops the refresh only while its access token's `exp` stays more
than 5 minutes ahead and the broker's token never earns 2 401s in a row [measured]. A placeholder
refresh token keeps the real one inside the broker: the grant the CLI sends carries the placeholder,
which the real token endpoint refuses [guess: the probe refused it at the mock; no real endpoint saw
it]. No managed case rewrote `auth.json` [measured].

In external mode the client owns the token. On a 401, Codex sent the client the server request
`account/chatgptAuthTokens/refresh` with `reason: "unauthorized"`, retried with the token the client
returned, and never called the token endpoint or wrote `auth.json` [measured]. A guest that answers
that request from the broker never puts a refresh token in the sandbox.

With the plan login, Codex also calls the ChatGPT backend outside a model call. In the 5 cases whose
`account/read` returned an account, Codex called `/backend-api/wham/accounts/check` for workspace
routing [measured]. In the expired-token case, the refresh failed, `account/read` returned no
account and no workspace routing, and Codex never called that path, yet the turn completed
[measured]. Codex also called the models, plugins, settings and analytics paths, and ran without
them after the mock's 404 [measured].

```bash
jq -c '.[] | {name, routing: (.account.workspaceRouting != null), accountsChecks: ([.otherPaths[] | select(test("accounts/check"))] | length), turn: .turn.status}' runs/plan-login/probe.json
jq -c '[.[].otherPaths[]] | unique' runs/plan-login/probe.json
```

```text
{"name":"managed, fresh","routing":true,"accountsChecks":1,"turn":"completed"}
{"name":"managed, last refresh 30 days ago","routing":true,"accountsChecks":1,"turn":"completed"}
{"name":"managed, access token expired","routing":false,"accountsChecks":0,"turn":"completed"}
{"name":"managed, model answers 401 once","routing":true,"accountsChecks":1,"turn":"completed"}
{"name":"managed, model answers 401 twice","routing":true,"accountsChecks":1,"turn":"failed"}
{"name":"external, model answers 401 once","routing":true,"accountsChecks":1,"turn":"completed"}
["200 /backend-api/wham/accounts/check","404 /backend-api/codex/analytics-events/events","404 /backend-api/codex/models","404 /backend-api/plugins/featured","404 /backend-api/ps/mcp","404 /backend-api/ps/plugins/installed","404 /backend-api/ps/plugins/list","404 /backend-api/ps/plugins/suggested/codex","404 /backend-api/wham/settings/user"]
```

## Item IDs, parallel calls and automatic compaction

Decisions it informs: the key the Codex guest gives a model response, and the setting that turns the
CLI's own compaction off.

[`probe-item-ids.ts`](probe-item-ids.ts) runs one turn per scenario with the Codex guest's own
config and model catalog, built by its `buildCodexConfig` and `buildModelCatalog`, so MCP tools
reach the model as plain functions. A scripted stand-in serves `/v1/responses` and records each
request body and the `call_id` of each function call it served. It never needs a key, and no request
leaves the machine. [`pick-scripted-reply.ts`](pick-scripted-reply.ts) picks each reply, and serves
one call at a time to a request that sets `parallel_tool_calls: false`, as the model API does. The
tool server holds a call for the topic `slow` for 2 seconds, so the gap between 2 calls shows
whether they overlap. Each scenario writes `summary.json`, `model-api.json`, `mcp.json`, `rpc.json`
and `scenario.json` to `runs/<scenario>/`.

```bash
PATH=<dir_of_codex_0.166.0>:$PATH bun probe-item-ids.ts
```

Expect 10 lines, each `<scenario>: completed`. Run each command below from this spike's folder.

### One `_meta.itemId` for each call

The CLI exposes the MCP tool as `find_note` inside a tool of type `namespace` named `mcp__nixie`
[measured]. In [`runs/item-ids-parallel/`](runs/item-ids-parallel/), response 1 carried 2 calls and
response 2 carried 1. Each call's `_meta.callId` equals the `call_id` of its function call, and its
`_meta.itemId` equals the `id` of that function call's output item, so the 2 calls of response 1 got
2 item IDs [measured]. The `_meta` keys are `callId`, `itemId`, `progressToken`, `sessionId`,
`threadId`, `windowId` and `x-codex-turn-metadata` [measured].

```bash
jq -c '.calls[] | {callId, itemId, modelRequest}' runs/item-ids-parallel/summary.json
```

```text
{"callId":"call_r1_slow","itemId":"fc_call_r1_slow","modelRequest":1}
{"callId":"call_r1_garden","itemId":"fc_call_r1_garden","modelRequest":1}
{"callId":"call_r2_tide","itemId":"fc_call_r2_tide","modelRequest":2}
```

`_meta.itemId` therefore keys a call, and never a model response. The stand-in gave each output item
its own `id`, as the model API does [guess: no real model ran in this probe]. The shared `ctc_…`
item ID in [the tool-call ID in `_meta`](#the-tool-call-id-in-_meta) came from the bundled catalog
entry, which wraps MCP tools in one script tool call; the guest's catalog entry sets `tool_mode` to
null and has no such call [measured].

### No setting stops parallel calls

Every model request that offered tools set `parallel_tool_calls: true`, under each setting the probe
tried [measured]:

| Scenario                  | Setting                                                                      | `parallel_tool_calls` | Gap between the 2 calls of response 1 |
| ------------------------- | ---------------------------------------------------------------------------- | --------------------- | ------------------------------------- |
| `item-ids-parallel`       | none                                                                         | `true`                | 2017 ms: one after the other          |
| `item-ids-catalog-serial` | catalog entry `supports_parallel_tool_calls: false`                          | `true`                | 2014 ms                               |
| `item-ids-mcp-parallel`   | `thread/start` config `mcp_servers.nixie.supports_parallel_tool_calls: true` | `true`                | 3 ms: at once                         |

`supports_parallel_tool_calls` under `[mcp_servers.<name>]` sets only whether the CLI runs a
server's calls at once. It defaults to false, and leaves the model request alone [measured]. The
0.166.0 catalog has no `supports_parallel_tool_calls` field: the binary's strings list the catalog's
fields, and that name appears only among the MCP server and tool fields [measured]. The
`thread/start` override took effect: in `item-ids-mcp-no-tools`,
`mcp_servers.nixie.enabled_tools: []` removed `find_note` from the request [measured]. The only
request with `parallel_tool_calls: false` was the CLI's own compaction request, which offers no
tools ([automatic compaction](#automatic-compaction)).

```bash
for r in item-ids-parallel item-ids-catalog-serial item-ids-mcp-parallel item-ids-mcp-no-tools; do echo "$r $(jq -c '{ptc: [.modelRequests[].parallelToolCalls] | unique, lastTool: .modelRequests[0].toolNames[-1]}' runs/$r/summary.json)"; done
```

```text
item-ids-parallel {"ptc":[true],"lastTool":"mcp__nixie/find_note"}
item-ids-catalog-serial {"ptc":[true],"lastTool":"mcp__nixie/find_note"}
item-ids-mcp-parallel {"ptc":[true],"lastTool":"mcp__nixie/find_note"}
item-ids-mcp-no-tools {"ptc":[true],"lastTool":"read_mcp_resource"}
```

### Usage updates split the responses

app-server sends one `thread/tokenUsage/updated` after each model response, and it sends
`item/started` for each `mcpToolCall` of a response before that response's usage update [measured].
So the calls that start between 2 usage updates came in one response, whether the CLI ran them one
after the other or at once. In the output below, each `|` is a usage update.

```bash
for r in item-ids-parallel item-ids-mcp-parallel compaction-default; do echo "$r: $(jq -r '[.[] | select(.method == "item/started" or .method == "thread/tokenUsage/updated") | if .method == "thread/tokenUsage/updated" then "|" elif .params.item.type == "mcpToolCall" then .params.item.id elif .params.item.type == "contextCompaction" then "compaction" else empty end] | join(" ")' runs/$r/rpc.json)"; done
```

```text
item-ids-parallel: call_r1_slow call_r1_garden | call_r2_tide | |
item-ids-mcp-parallel: call_r1_slow call_r1_garden | call_r2_tide | |
compaction-default: call_l1_garden | call_l2_boat | compaction | | | call_l3_tide | compaction | | | call_l4_moon | compaction | | | |
```

A compaction adds usage updates of its own, because the CLI's compaction request is a model call
too.

### Automatic compaction

In the compaction scenarios, response 1 reports 1,000 input tokens and responses 2 to 5 report
250,000 each, past the default limit of 244,800: 90% of the catalog entry's `context_window` of
272,000. Without a setting, in [`runs/compaction-default/`](runs/compaction-default/), the CLI
compacted after each response past the limit [measured]:

- It sent the compaction to the same `/v1/responses` path, with no tools,
  `parallel_tool_calls: false`, and a last user message that opens
  `You are performing a CONTEXT CHECKPOINT COMPACTION`. It called no other path [measured].
- app-server sent `item/started` and `item/completed` for an item of type `contextCompaction`, in
  the same turn, between the tool calls [measured].
- app-server never sent `thread/compacted`, though its protocol lists it [measured].
- The next model request held the system message, the user's message, and a user message that opens
  `Another language model started to solve this problem and produced a summary of i…` [measured].

Set `model_context_window` in the `config` map of `thread/start` to a number far past any real
context, such as `9000000000000`. In [`runs/compaction-window-huge/`](runs/compaction-window-huge/),
the same 5 responses ran with no compaction [measured]. `thread/tokenUsage/updated` then reports
`modelContextWindow` as 8550000000000, 95% of the value set [measured].

A catalog entry with no `context_window` also stops compaction, in
[`runs/compaction-catalog-no-window/`](runs/compaction-catalog-no-window/), and makes
`modelContextWindow` null [measured]. The guest writes that catalog itself. The other candidates
fail:

| Scenario                    | Setting                                         | Outcome                                                        |
| --------------------------- | ----------------------------------------------- | -------------------------------------------------------------- |
| `compaction-limit-huge`     | `model_auto_compact_token_limit: 9000000000000` | 3 compactions: the CLI caps the limit at 90% of the window     |
| `compaction-limit-zero`     | `model_auto_compact_token_limit: 0`             | 5 compactions: one before each model request                   |
| `compaction-limit-negative` | `model_auto_compact_token_limit: -1`            | 5 compactions                                                  |
| none kept                   | `model_context_window: null`                    | `thread/start` failed: `invalid type: string "", expected i64` |

```bash
for r in compaction-default compaction-limit-huge compaction-limit-zero compaction-limit-negative compaction-window-huge compaction-catalog-no-window; do echo "$r $(jq -c '{requests: [.modelRequests[].kind | if . == "compaction" then "C" else "S" end] | join(""), compactionItems: [.completedItemTypes[] | select(. == "contextCompaction")] | length, threadCompacted: (.methodCounts["thread/compacted"] // 0)}' runs/$r/summary.json)"; done
```

```text
compaction-default {"requests":"SSCSCSCS","compactionItems":3,"threadCompacted":0}
compaction-limit-huge {"requests":"SSCSCSCS","compactionItems":3,"threadCompacted":0}
compaction-limit-zero {"requests":"CSCSCSCSCS","compactionItems":5,"threadCompacted":0}
compaction-limit-negative {"requests":"CSCSCSCSCS","compactionItems":5,"threadCompacted":0}
compaction-window-huge {"requests":"SSSSS","compactionItems":0,"threadCompacted":0}
compaction-catalog-no-window {"requests":"SSSSS","compactionItems":0,"threadCompacted":0}
```

`S` is a scripted model request and `C` a compaction request.

## Capabilities

Decision it informs: the `codex` entry of `harnessCapabilities`.

| Capability          | What shows it                                                                                                 | Source             |
| ------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------ |
| `tools`             | The tool turn called `find_note` twice and replied with both notes.                                           | [measured]         |
| `fresh-session`     | `thread/start` returned a new thread for the first and third processes.                                       | [measured]         |
| `resume`            | The second process resumed the thread by ID and named `garden, boat, slow`.                                   | [measured]         |
| `resume-at-entry`   | On a `thread/fork` with `lastTurnId`, the model listed only the first turn's message and the new one.         | [measured]         |
| `live-messages`     | `turn/steer` during the slow tool call made the reply end with `kiwi`.                                        | [measured]         |
| `interrupt`         | `turn/interrupt` ended the turn as `interrupted`, and the MCP server got `notifications/cancelled`.           | [measured]         |
| `summarize`         | `thread/compact/start` produced a `contextCompaction` item.                                                   | [measured]         |
| `structured-output` | `outputSchema` on `turn/start` gave the reply `{"note":"The blue rowing boat is moored at the north jetty."}` | [measured]         |
| `images`            | A `localImage` of a red square got the reply `Red`.                                                           | [measured]         |
| `turn-limit`        | Codex has no turn limit setting; the guest counts tool calls and sends `turn/interrupt`.                      | [read in the code] |
| `call-usage`        | One `thread/tokenUsage/updated` for each model call, equal to the API's usage.                                | [measured]         |
| `context-window`    | `tokenUsage.modelContextWindow` was 258400.                                                                   | [measured]         |

A search of the 0.166.0 binary's strings for `max_turns`, `turn_limit` and `max_tool_calls` found
none [measured], so a turn limit is the guest's own count. The interrupt row shows the guest can act
on that count mid-call.

`codex exec --json` gives less. The model-eval spike read one `usage` per turn, and on a resumed
session that usage was the session's running total
([`codex-converse.ts`](../model-eval/codex-converse.ts)) [read in the code]. `codex exec` takes
`--output-schema <FILE>` and `--image <FILE>` [read in the code]. A turn there is one process, so a
steer, an interrupt short of killing the process, and a fork after an entry have no request [read in
the code].

## Verdict

Build the Codex guest on `codex app-server`. Each of the 12 capabilities above has a request or a
notification that this spike used, except `turn-limit`, which the guest counts itself.

| Option                           | Capabilities it can declare                                                     | Effort                                                         | Risk                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `codex app-server` (recommended) | all 12                                                                          | a JSON-RPC client over stdio, about 150 lines in this spike    | the CLI labels app-server experimental, so a release can rename a method; the pin and `generate-ts` show it |
| `codex exec --json`, once a turn | `tools`, `fresh-session`, `resume`, `images`, `structured-output`, `turn-limit` | one process and one JSON line parser a turn, as model-eval has | no usage per call, so no `call` frame; a resumed session reports a running total                            |

The Codex guest needs 5 things from this spike:

1. Set `supports_websockets = false` on its model provider, so no call leaves as a websocket.
2. Put `tool_output_token_limit` at the top level of `config.toml`.
3. Run Codex in a working directory with its own `git init` and no remote, so `_meta` carries no
   remote or commit of a repo around it.
4. Send a `call` frame only for a `thread/tokenUsage/updated` that passes the
   [2 conditions](#usage-for-each-model-call).
5. For a ChatGPT plan login, log in with `chatgptAuthTokens` and answer
   `account/chatgptAuthTokens/refresh` from the broker, so the CLI never holds or spends a refresh
   token ([a ChatGPT plan login](#a-chatgpt-plan-login)).

These would change the pick:

- a Codex release that stops sending `thread/tokenUsage/updated` once a call, or drops `callId` from
  `_meta`;
- a Codex release that sends a call over a websocket with `supports_websockets = false`;
- a Codex guest that needs only one-shot roles, such as the checker, where `exec` costs less to
  build.

## Untested

- `thread/revert`, which the spike read in the protocol and never called.
- A resume or a fork of a thread with a single model call.
- The built-in `openai` provider, and a custom provider that leaves out `supports_websockets`.
- Automatic compaction against a real model: the probe reported its usage from a stand-in.
- A model call that fails or retries.
- Reasoning effort above `low`, and models other than `gpt-6-luna`.
- An MCP server that refuses the bearer token, and an MCP server that is down at `required = true`.
- Codex inside an imp sandbox, behind the real model gateway.
- A plan login against the real ChatGPT backend and token endpoint, and an external-mode login whose
  model calls answer 401 twice.
