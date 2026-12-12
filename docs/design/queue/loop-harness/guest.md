# The guest of the loop harness

- **Status:** agreed
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

This part is for the builder of the guest and its profile, and of tool search, parts 3 and 5 of the
[build order](README.md#readiness). It also holds the roles and the checker, of part 7.

The guest takes one model input in a frame, sends it to the model API through the provider package,
and answers with the model's message. It stores nothing, calls no tool and retries nothing. Pick the
harness by name in a model profile, as for the 2 harnesses that exist.

## Shape

```mermaid
flowchart LR
  host[step on the host] -->|"request, abort"| guest[guest]
  guest -->|"answer, failed"| host
  guest --> adapter[model adapter]
  adapter -->|"stand-in credential"| broker[credential broker]
  broker -->|"API key or Claude plan token"| api[model API]
  broker -->|"route key"| gateway[model gateway]
  gateway -->|"plan login"| plan[ChatGPT plan]
```

## Contracts

```ts
// wire library, under the entry @heynixie/wire/loop
type LoopHostFrame =
  | {
      type: 'request';
      request: number;
      profile: LoopTurnProfile;
      input: FrameInput;
      output?: JSONObject; // a JSON Schema that the answer's text must fit. Only the checker sets it.
    }
  | { type: 'abort'; request: number };

type LoopGuestFrame = { request: number } & ModelAnswer;

type ModelAnswer =
  // usage is absent when the stream reported none, and the host then counts nothing
  | { type: 'answer'; message: AnswerMessage; stop: Stop; usage?: ModelCallUsage }
  | {
      type: 'failed';
      // invalid_request is a request the model API refuses as the caller's fault, such as too many
      // images. The host never sends its input again.
      error: ModelAPIErrorKind | 'overflow' | 'invalid_request' | 'auth' | 'aborted' | 'guest';
      detail: string;
      usage?: ModelCallUsage; // what the stream reported before it ended
    };

type Stop = 'end' | 'calls' | 'output_cap' | 'refusal';

// The input that buildInput gives, with each image's bytes in place of its digest
type FrameInput = ModelInput<FrameBlock>;

type FrameBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: string; data: string }; // the bytes in base64

// Joins the wire library's TurnProfile union, which the `harness` field tells apart, so
// Harness.toTurnProfile returns it. A 'one-off' use, such as a check, gets cacheLifetime 'short'.
interface LoopTurnProfile {
  harness: 'loop';
  api: 'anthropic-messages' | 'openai-responses';
  model: string;
  baseURL: string; // where the guest sends the request: the broker's or the gateway's URL for it
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  cacheLifetime: 'short' | 'long';
  credential:
    | { kind: 'api_key' }
    | { kind: 'claude_plan' }
    | { kind: 'chatgpt_plan'; accountID: string; planType: string };
}
```

```ts
// guests/loop. Adapters: one per row of the table in Constraints, 4 in all, and a scripted model
// for tests.
interface ModelAdapter {
  // output is the frame's output schema, set only for a check
  request(
    input: FrameInput,
    profile: LoopTurnProfile,
    signal: AbortSignal,
    output?: JSONObject,
  ): Promise<ModelAnswer>;
}
```

```ts
// sessions module. The step and the checker runner both talk to a guest through this, and the
// sandbox's spawn backs it. A test passes a scripted one.
const guest = await startLoopGuest(sandbox, harness); // runs the harness record's one entry file

interface LoopGuest {
  send(frame: LoopHostFrame): Promise<void>;
  frames: AsyncIterable<unknown>; // the host parses each as a LoopGuestFrame; ends on close
  stop(): Promise<void>;
}
```

```ts
// tools module. The one tool that finds a deferred tool: tool.search, which the model reads as
// mcp__nixie__tool_search.
const found = await searchTools({ query: 'send an email', limit: 5 }, run);
// → { tools: ['mcp__nixie__mail_send'] }, each a deferred tool of the transcript's tool list
// The result message holds those names as its text and as its `loads`, as in records.
```

```yaml
# a profile in the deployment config
models:
  profiles:
    claude:
      harness: loop
      api: anthropic-messages
      base_url: https://api.anthropic.com
      credential: deployment:claude
      model: claude-opus-5-5
      effort: high
      context_window: 200000
      # optional from here on, each with its default
      images: { count: 100, bytes: 25165824 } # the most one request carries
      cache_ttl: 5m # or 1h, as the Agent SDK profile has it. 5m is `short` in the frame.
      plan_login: false # true when the credential is a plan login
      tool_search: true # false for a model that cannot load a tool inside a conversation
```

```ts
// models module
const loopHarnessDefinition: HarnessDefinition<'loop', LoopProfile>;

// Beside the capability table, and keyed the same way. For null, the role's fit comes from the
// capability table.
const harnessRoles: Record<HarnessID, ReadonlySet<ModelRole> | null>;

checkHarnessFit(profile, role); // → { fits: false, missing: [], role: 'call' }
// It reads harnessRoles first, and the capability table with the role's needs when that is null.

interface Harness {
  // …existing fields
  roles: ReadonlySet<ModelRole> | null; // its row of harnessRoles
}
```

## Constraints

Frames:

- The host sends one `request` frame for each `model.request_started` record and one for each check,
  and the guest answers each with exactly one `answer` or `failed` frame that holds the same
  `request`.
- On an `abort` frame the guest aborts the request and answers `failed` with the error `aborted`.
- The guest sends the provider package no retry count above 0.
- The host parses each frame against the frame schema. The host ends the request as `failed` with
  the error `guest` when a frame for the open request fails the schema, when the channel closes
  before the request ends, or when a `failed` frame holds the error `aborted` and the host sent no
  `abort`.
- The guest reads no file and writes none. It holds no state between 2 requests but the open
  connection.

Adapters:

| Profile                                       | Adapter of the provider package | What the guest changes                                                                   |
| --------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------- |
| `api: anthropic-messages`                     | `anthropicProvider`             | the base URL and the key                                                                 |
| `api: anthropic-messages`, `plan_login: true` | `anthropicProvider`             | the base URL, and the plan stand-in as the key                                           |
| `api: openai-responses`                       | `openaiProvider`                | the base URL and the key                                                                 |
| `api: openai-responses`, `plan_login: true`   | the `openai-codex` provider     | a credential store that holds the stand-in, and a `fetch` wrapper with the 3 rules below |

- The host sets the frame's `credential` from the profile: `api_key` without `plan_login`, and with
  it `claude_plan` for `anthropic-messages` and `chatgpt_plan` for `openai-responses`.
- Only the files of `guests/loop` that implement `ModelAdapter` import the provider package.
- An adapter maps `FrameInput` to the package's messages and the package's answer to
  `AnswerMessage`, and it adds no text, no time and no ID of its own. It gives each result the
  provider's call ID of the call that the result's `call` names.
- The package wants a timestamp on each message, and an adapter sets every one to 0.
- An adapter fills an answer's `source` with the package's own names for its provider and API, and
  the frame's model. The package sends a reasoning block back only when all 3 match its own, so a
  name from the profile would drop reasoning without an error. An adapter gives the package each
  stored assistant message with its `source` and each call with its `signature`.
- The package names no refusal among its stop reasons. An adapter reads the model API's own stop
  reason from the package's answer to tell `refusal` from `end`.
- An adapter gives `invalid_request` for an error that the model API marks as the caller's fault,
  such as HTTP 400 with `invalid_request_error`, and `overflow` only for an input past the context
  window. The package reports a refusal for too many images as a plain error.
- When `output` is set, the adapter asks the package for an answer that fits the schema, and sends
  no tools.
- Each adapter defines its model with no fallback models, because the model gateway refuses a body
  that sets `fallbacks`.
- Each `openai-responses` adapter sends `store: false`.
- The plan adapter's `fetch` wrapper sends the request to `<baseURL>/responses`, sends the body as
  plain JSON, and removes the `chatgpt-account-id` header.
- The plan adapter sets no `service_tier`, which the gateway's plan route refuses.
- An adapter drops every call from an answer whose `stop` is `output_cap` or `refusal`, because a
  call that the cap cut holds part of its input.

Credentials:

- The guest holds a stand-in and never a model credential. The credential broker sets the real value
  in the header that the profile's harness record names, whatever the stand-in holds, as it does for
  each harness today. The models module builds that record for each profile, so the header follows
  the profile's credential.
- For an API key, the stand-in is the wire library's `brokerPlaceholder`.
- For a Claude plan login, the stand-in is `brokerPlaceholder` after the prefix that the provider
  package reads as the mark of a plan token. The package then sends the plan's request shape with a
  bearer header, and the broker puts the plan token in that header.
- For a ChatGPT plan login, the stand-in is an unsigned token in the shape the provider package
  parses, with the account ID from the profile's `credential`. The broker replaces it with the route
  key, and the gateway holds the login.

Tool search:

- The tool list at the front of a request is the opening record's, and it never changes inside a
  transcript. It holds every tool the task run may call. A tool with `isDeferred` is one the model
  cannot call yet and whose definition it has not read.
- Every tool name that a model reads or writes is the name that `toSDKToolName` in the tools module
  gives, such as `mcp__nixie__mail_send`, because a model API refuses a name with a dot. That name
  is in the opening record's `tools`, in the block of deferred names, in each `loads` and in each
  call of an answer. The host finds its own name for a call with `findHeldToolName`.
- A test of the tool registry refuses 2 tools that `toSDKToolName` gives one name, and a name past
  64 characters.
- The opening's first message ends with one labelled block that lists the name of each deferred
  tool, and no description. The system prompt that `renderSessionPrompt` gives lists the groups of
  deferred tools, as it does on the Agent SDK harness. With tool search off no tool is deferred, so
  the prompt lists no group and every tool is loaded.
- The search is a tool of nixie's own that is never deferred. It matches the query against each
  deferred tool's name, description and argument names, and returns 5 tools unless the model asks
  for another count. It passes the tool call steps and the decision point as any tool does.
- A search's result message holds the names of the tools it found in `loads`. From that message on,
  the model calls each as any tool, for the rest of the transcript. A search that finds nothing
  loads nothing and is no error.
- A call that names a deferred tool which no result before the call's own message loads gets an
  error result that tells the model to search for the tool first. The tool does not run. A search in
  the same message as the call loads the tool too late for that call.
- An opening record with the reason `compaction` holds no `isDeferred` on a tool that the superseded
  transcript had loaded, so the model never searches for a tool twice.
- Each adapter turns the tool list and each `loads` into what its API takes:

  | API                  | The tool list                                            | A result with `loads`                                                                                                          |
  | -------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
  | `anthropic-messages` | every tool, each deferred one with `defer_loading: true` | the search's `tool_result`, whose content is one `tool_reference` block for each tool found                                    |
  | `openai-responses`   | every tool that is not deferred                          | the search's result, then a completed `tool_search_call` and `tool_search_output` pair that holds each found tool's definition |

- The search is a plain tool call on both APIs. An adapter never declares an API's own search tool,
  so an answer never holds a search call that the provider package cannot read.
- Given the tool list unchanged, the provider package sends none of these shapes. Each adapter sets
  them in the package's `onPayload` hook, which gives the adapter the request body before the
  package sends it. An adapter never gives the package a `toolsAdded`.
- An `anthropic-messages` adapter sets `defer_loading` on each deferred tool, and puts the
  `tool_reference` blocks in place of the content of each result with `loads`. On a plan login it
  writes each name as the package sent that tool's name.
- An `openai-responses` adapter takes each deferred tool out of the tool list, and puts the pair
  after each result with `loads`. The pair's call ID is the search call's ID with a fixed suffix.
  The API needs each call ID to be unique and at most 64 characters long, so when the suffixed ID
  would run past 64 characters, the adapter shortens the search call's ID and puts a short hash of
  the whole search call's ID before the suffix.
- Both APIs put a loaded definition after the cached prefix and before the next message, so a load
  costs no cache miss. The Messages API refuses a list in which every tool is deferred, and a
  deferred tool that holds a cache breakpoint.
- A profile with `tool_search: false` defers no tool. Its opening record holds no `isDeferred`, no
  block of deferred names and no search tool.

The model gateway:

- The harness changes nothing in the gateway. The host sends one request at a time on a thread, as
  in [steps](steps.md#constraints), and each adapter sends `store: false`.

Selecting the harness:

- `loop` joins the wire library's harness IDs, and the models module holds its definition in a file
  of its own. The profile schema is a strict object with the keys of the example above and `prices`,
  the key every harness's profile has.
- The harness's row in the capability table is empty. No code reads a capability to decide what this
  harness does: the step reads `contextWindow` and `roles` from the harness record.
- The harness record's `session` is null. Its `roles` are `conversation`, `task` and `checker`. It
  never holds `call`, which is out of scope in [steps](steps.md#out-of-scope).
- The config's load and a task's start call `checkHarnessFit` with the role, and name the role when
  it is missing.
- A role's runner takes the loop step when the harness record's `roles` is not null, and never
  compares a harness ID.
- The harness record names the guest `loop`, its entry file and its image key. Its `check` entry
  names the same file as its `turn` entry, so the checker's startup builds its guest command as it
  does today. The guest's image holds Bun, the guest and the provider package, and no agent CLI.
- The harness record's `toolUseMetaKey` and `toolCallWaitMs` are null and `rewritesRequests` is
  false. Its `secretHeader` is `x-api-key` for a profile on an Anthropic API key and `bearer` for
  every other profile, and its `contextWindow` is the profile's.
- A tool that keys its rows by session, such as the web fetch links, takes the sequence of the
  transcript's opening record as the session key. Every opening record, whatever its reason,
  therefore starts a new set of link IDs, as a new session does today.
- The provider package is `@earendil-works/pi-ai`, pinned at 1.8.0 in the workspace catalog, the
  version both spikes ran. The `zgeoff/import-zones` lint rule gains a zone that refuses the package
  outside `guests/loop`.
- The package brings 11 dependencies. A request of the guest runs 4 of them: the Anthropic SDK, the
  OpenAI SDK, and the package's own schema and telemetry packages. The guest gives the telemetry
  package no exporter, so it sends nothing. The rest, such as 2 cloud SDKs, sit unused in the
  guest's image.
- At the swap, the profile schema refuses the `harness` key with an error that says to delete it.

The `checker` role:

- A check is one `request` frame with `output` set, and one answer. Its input is the check's system
  prompt and one user message with the check's input, and its `request` is a number the runner
  counts for itself.
- When the profile's harness record has `roles`, the checker runner starts a guest with
  `startLoopGuest` for each check, in the sandbox it holds today, and stops it after the answer. 2
  checks at once are 2 guest processes. On an older harness the runner sends `CheckRequest` to the
  `check` entry, as today.
- The runner parses the answer's text as JSON and checks it against the check's own schema. An
  answer that fails either, a `failed` frame and a guest that dies each give the runner's "unsure"
  answer.
- The runner prices the answer's usage with the profile's `prices`, in place of the `costUSD` that a
  `CheckReply` carries.
- A check writes no transcript record and takes no task step, as a check writes no session today.
- The 2 older harnesses go only when a check passes on this harness, on each API a deployment uses.

## Designer's calls and assumptions

- **The harness names the roles it serves, and declares no capabilities.** The 14 capabilities
  describe frames this harness never sends, such as a resume key or a summarize frame, and the
  conversation's needs include `resume`. Declaring capabilities it has no frame for was the other
  option, and it would have made the frame encoder's checks false.
- **The frame carries the whole input, and the guest keeps no messages.** A guest that dies then
  loses nothing, and the host never asks what the guest holds. Sending only the new messages to a
  guest that keeps the rest was the other option, and it saves bytes on a channel inside one
  machine.
- **The guest holds no loop, so the provider package's loop package has no use here.** The host
  decides each next request.
- **The gateway gains no rule for this harness.** 2 refusals on a route of the harness were the
  other option: one for a body that asks the provider to store it, and one for a second request from
  a sandbox with one in flight. The gateway registers a sandbox with no harness, so both needed a
  new version of its store, and the second refused the checker's 2 checks at once. Both belong with
  the check of each request against the host's input, in
  [Linear](https://linear.app/zgeoff/issue/GEO-2981).
- **Assumes the plain placeholder gives the API-key request shape.**
  [The request probe](../../../../research/pi-durable-guest/results.md) sent `x-api-key` with the
  placeholder to the Anthropic path and a bearer to the OpenAI path, with only the caller's system
  prompt. No request in it passed a broker. The builder sends one request through a real sandbox's
  broker first. When the API refuses it, the builder reports the refusal before building further.
- **Assumes the Claude plan stand-in gives the plan's request shape, and that the broker's token is
  accepted on it.** [The spike](../../../../research/loop-harness-steps/results.md) ran a whole turn
  with tools on a Claude plan login, with the stand-in in the guest and a local program in the
  broker's place. nixie's own broker did not run. Before building the Claude plan profile, the
  builder sends one request on it through a real sandbox's broker. When the API refuses it, the
  builder stops and reports the refusal, and the profile's schema refuses `plan_login` on that `api`
  until the fix.
- **Assumes the provider package gives an answer that fits a schema, on each API.** No spike sent a
  request with `output`. Before building the checker, the builder sends one check on each API. When
  the package cannot, the builder reports it, the checker stays on an older harness, and the swap
  waits.
- **The search is nixie's own, and each API loads the tools it finds.** The shapes in the table come
  from the docs of both APIs: a `tool_reference` block in a custom tool's result on the Messages
  API, and a `tool_search_output` item on the Responses API, from `gpt-5.4` on. Each API's hosted
  search was the other option. It ranks by its own rule on each API, so the 2 would differ, and the
  search hints that nixie's tool groups hold today would go unused. Declaring the Responses API's
  own client-executed `tool_search` tool was a third. The package's stream reader drops a
  `tool_search_call` item, so the adapter would have to read the stream itself.
- **Each adapter writes the tool shapes itself, in the package's payload hook.** Version 1.8.0 adds
  a tool inside a conversation its own way, from a system message with `toolsAdded`. On the Messages
  API it sends a `tool_addition` block under a beta header, and only for a model whose entry allows
  it. Otherwise it sends the grown tool list at the front, which misses the cache on every load. On
  the Responses API it writes the documented pair and also adds the loaded tool to the tool list at
  the front. Using that was the other option, and it ties tool search to a beta and to the package's
  table of models, and changes the cached prefix on the Responses API.
- **The OpenAI API and both plan logins take these shapes and keep the cache, as
  [a spike](../../../../research/loop-tool-load-cache/README.md) measured.** The spike sent one
  completed load on each of the 3 routes, with one model on each route and effort `low` requested.
  On each route, the request after the search's result read as much from the cache as the second
  request of a control sequence, which loaded nothing and replayed a different first call. The
  request after the load read every token that the OpenAI API and the Claude plan had reported
  reading or writing before it, and 3,072 of 3,184 input tokens on the ChatGPT plan, which counts
  the cache in blocks of 128 tokens. For `gpt-6-luna`, the package declares the tools in an
  `additional_tools` item at the head of the input, and the Responses adapters take each deferred
  tool out of that item.
- **Assumes the Anthropic API key route takes the Messages shapes and keeps the cache.** No spike
  sent a load on that route. Its adapter sends `x-api-key`, and the plan adapter sends the package's
  plan request shape, so the Claude plan's result does not stand for it. Settle it with the
  measurement in [Open questions](#open-questions). To measure, send one search that loads a tool
  with an Anthropic API key, then send the next request from a new guest process. Read that
  request's cached tokens, and build the stored input again to check that the second request repeats
  each earlier message of the first byte for byte, once the cache markers are removed. Part 5 is
  built on the 3 routes that passed, and does not wait for this route, because no deployment holds
  an Anthropic API key to measure with. A release build serves a profile on that route today,
  unmeasured, which is an accepted risk: you chose the profile, you see a refused request or a
  higher bill, and you undo it with one config edit. When the route refuses a shape or misses the
  cache, set `tool_search: false` on that profile, and bring the result to the owner.
- **The model reads each tool by the name it reads on the Agent SDK guest today.** The prompts and
  skills that name a tool then stay true, and the tools module holds both directions of the mapping.
  A shorter name with no `mcp__nixie__` prefix was the other option, and it is a second mapping to
  keep in step with the first until the swap.
- **A profile turns tool search off, and nixie keeps no table of models.** A profile's model is any
  name, so nixie cannot tell which model loads a tool inside a conversation. Refusing such a profile
  when the config loads was the other option, and it needs that table. A profile that leaves the
  search on for a model that cannot load a tool fails with `invalid_request`, which shows the API's
  message. On the Messages API it fails on its first request, and on the Responses API on the first
  request after a search finds a tool.
- **Assumes the ChatGPT plan route answers the plan adapter with those 3 changes.** The spike ran it
  against the gateway's plan route with the route key in the guest and no broker. The builder runs
  one turn through the broker. When the gateway refuses, its message names the rule, and the builder
  fixes the wrapper.

## Accepted risks

- **The provider package changes the request it sends on a plan token.** On the Claude plan token it
  adds a first system block and a placeholder tool, and sends nixie's prompt as the second block. It
  reaches the model as text nixie did not write, and shows in the turn-input capture. A profile on
  an API key gets none of it. The package also renames a tool whose whole name is one of 17 names it
  keeps, such as `skill` or `task`. No nixie tool has such a name today, and the builder adds a test
  of the tool registry that refuses one.

## Builder decides

- The size row and the image recipe of the guest's sandbox.
- How the guest reads frames from the channel that the sandbox adapter gives its process.
- The names of the adapter files.
- Where the host reads the account ID and the plan type of a ChatGPT plan login.
- How each adapter maps `effort` and the cache lifetime onto its API.

## Out of scope

- A provider that the 4 adapters do not reach. A new provider is a new adapter and a new `api`
  value.
- The web socket transport of the plan provider. Every request goes over plain HTTP.
- The speech layer of a call, which reaches its own model through the speech adapter.
- A check of the request the provider gets against the input the host built. A guest that outside
  text takes over can send a request the host did not build, ask the provider to store it, or send 2
  at once past one spend check, as each older guest can today. You would notice none of these, so
  they cannot be accepted risks. The fix is a relay that holds the host's input, in
  [Linear](https://linear.app/zgeoff/issue/GEO-2981).

## Open questions

- **For a measurement: does a tool load keep the cache on the Anthropic API key route?**
  [A spike](../../../../research/loop-tool-load-cache/README.md) measured the OpenAI API and both
  plan logins, and no spike sent a load with an Anthropic API key. Run the measurement in
  [Designer's calls and assumptions](#designers-calls-and-assumptions). Part 5 does not wait for it.
  [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
- **For a measurement: does the guest behave the same in a real sandbox on an API key?** A turn with
  tools passed in a real sandbox, behind nixie's broker, on a Claude plan login and on a ChatGPT
  plan through the model gateway's plan route. No turn has run there on an OpenAI API key or an
  Anthropic API key, and a release build serves a profile on either key unmeasured.
  [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
