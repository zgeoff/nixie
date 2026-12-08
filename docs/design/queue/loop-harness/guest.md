# The guest of the loop harness

- **Status:** draft
- **Work item:** [the design of the thin-loop harness](https://linear.app/zgeoff/issue/GEO-2978)
- **Decision records:** [0060](../../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

The guest takes one model input in a frame, sends it to the model API through the provider package,
and answers with the model's message. It stores nothing, calls no tool and retries nothing. A model
profile picks the harness by name, beside the 2 harnesses that exist.

## Shape

```mermaid
flowchart LR
  host[step on the host] -->|"request, abort"| guest[guest]
  guest -->|"answer, failed"| host
  guest --> adapter[model adapter]
  adapter -->|"stand-in credential"| broker[credential broker]
  broker -->|"API key or plan token"| api[model API]
  broker -->|"route key"| gateway[model gateway]
  gateway -->|"plan login"| plan[ChatGPT plan]
```

## Contracts

```ts
// wire library, under the entry @heynixie/wire/loop
type LoopHostFrame =
  | { type: 'request'; requestID: string; profile: LoopTurnProfile; input: ModelInput }
  | { type: 'abort'; requestID: string };

type LoopGuestFrame =
  | { type: 'answer'; requestID: string; message: AnswerMessage; stop: Stop; usage: ModelCallUsage }
  | {
      type: 'failed';
      requestID: string;
      error: ModelAPIErrorKind | 'overflow' | 'auth' | 'aborted' | 'guest';
      detail: string;
      retryAt?: number; // the time the model API named, in milliseconds
      usage?: ModelCallUsage; // what the stream reported before it ended
    };

type Stop = 'end' | 'calls' | 'output_cap' | 'refusal';

interface LoopTurnProfile {
  harness: 'loop';
  api: 'anthropic-messages' | 'openai-responses';
  model: string;
  baseURL: string; // the profile's base URL, then the sandbox name and the profile ID
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  cacheLifetime: 'short' | 'long';
  planLogin: { accountID: string; planType: string } | null;
}
```

```ts
// guests/loop. Adapters: one per row of the table in Constraints, and a scripted model for tests.
interface ModelAdapter {
  request(input: ModelInput, profile: LoopTurnProfile, signal: AbortSignal): Promise<ModelAnswer>;
}

type ModelAnswer = Omit<Extract<LoopGuestFrame, { type: 'answer' | 'failed' }>, 'requestID'>;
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
      plan_login: false
```

```ts
// models module
const loopHarnessDefinition: HarnessDefinition<'loop', LoopProfile>;

interface Harness {
  // …existing fields
  roles: ReadonlySet<ModelRole> | null; // the roles the harness serves, or null to check capabilities
}
```

## Constraints

Frames:

- The host sends one `request` frame for each `model.request_started` record, and the guest answers
  each with exactly one `answer` or `failed` frame.
- On an `abort` frame the guest aborts the request and answers `failed` with the error `aborted`.
- The guest sends the provider package no retry count above 0.
- A frame that fails its schema fails the step with the error `guest`.
- The guest reads no file and writes none. It holds no state between 2 requests but the open
  connection.

Adapters:

| Profile                                     | Adapter of the provider package | What the guest changes                                                                   |
| ------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------- |
| `api: anthropic-messages`                   | `anthropicProvider`             | the base URL and the key                                                                 |
| `api: openai-responses`                     | `openaiProvider`                | the base URL and the key                                                                 |
| `api: openai-responses`, `plan_login: true` | the `openai-codex` provider     | a credential store that holds the stand-in, and a `fetch` wrapper with the 3 rules below |

- Only the files of `guests/loop` that implement `ModelAdapter` import the provider package.
- An adapter maps `ModelInput` to the package's messages and the package's answer to
  `AnswerMessage`, and it adds no text, no time and no ID of its own.
- Each adapter defines its model with no fallback models, because the model gateway refuses a body
  that sets `fallbacks`.
- The plan adapter's `fetch` wrapper sends the request to `<baseURL>/responses`, sends the body as
  plain JSON, and removes the `chatgpt-account-id` header.
- The plan adapter sets no `service_tier`, which the gateway's plan route refuses.

Credentials:

- The guest holds a stand-in and never a model credential. The credential broker sets the real value
  in the header that the profile's harness record names, as it does for each harness today.
- For an API key, the stand-in is the wire library's `brokerPlaceholder`.
- For a ChatGPT plan login, the stand-in is an unsigned token in the shape the provider package
  parses, with the account ID from `planLogin`. The broker replaces it with the route key, and the
  gateway holds the login.

Selecting the harness:

- `loop` joins the wire library's harness IDs, and the models module holds its definition in a file
  of its own. The profile schema refuses a key that the guest does not read.
- The harness record's `session` is null. Its `roles` are `conversation`, `task` and `worker`.
- The config's load and a task's start check a harness with `roles` against that set, and name the
  role when it is missing. They check a harness with null `roles` against the capability table, as
  today.
- The step function of a role reads the harness record to pick the loop harness's step, and never
  compares a harness ID.
- The harness record names the guest `loop`, its entry file and its image key. The guest's image
  holds Bun, the guest and the provider package, and no agent CLI.
- The harness record's `toolUseMetaKey` and `toolCallWaitMs` are null and `rewritesRequests` is
  false. Its `secretHeader` is `x-api-key` for an Anthropic API key and `bearer` otherwise, and its
  `contextWindow` is the profile's.
- The config's check that a worker's time limit fits the tool-call wait skips a harness with
  `roles`, because the host awaits each tool and no runtime drops a late result.
- A tool that keys its rows by session, such as the web fetch links, takes the sequence of the
  transcript's opening record as the session key.
- The provider package is `@earendil-works/pi-ai`, pinned in the workspace catalog. Both spikes ran
  version 1.8.0.

## Designer's calls and assumptions

- **The harness names the roles it serves, and declares no capabilities.** The 14 capabilities
  describe frames this harness never sends, such as a resume key or a summarize frame, and the
  conversation's needs include `resume`. Declaring capabilities it has no frame for was the other
  option, and it would have made the frame encoder's checks false.
- **The frame carries the whole input, and the guest keeps no messages.** A guest that dies then
  loses nothing, and the host never asks what the guest holds. Sending only the new messages to a
  guest that keeps the rest was the other option, and it saves bytes on a channel inside one
  machine.
- **Assumes the plain placeholder gives the API-key request shape.**
  [The request probe](../../../../research/pi-durable-guest/results.md) sent `x-api-key` with the
  placeholder to the Anthropic path and a bearer to the OpenAI path, with only the caller's system
  prompt. No request in it passed a broker. The builder sends one request through a real sandbox's
  broker first. When the API refuses it, the builder reports the refusal before building further.
- **Assumes the ChatGPT plan route answers the plan adapter with those 3 changes.**
  [The spike](../../../../research/thin-loop-on-the-log/results.md) ran it against the gateway's
  plan route with the route key in the guest and no broker. The builder runs one turn through the
  broker. When the gateway refuses, its message names the rule, and the builder fixes the wrapper.

## Accepted risks

- **The provider package changes the request it sends on a plan token.** On the Claude plan token it
  adds a first system block, a placeholder tool and an effort message. It reaches the model as text
  nixie did not write, and shows in the turn-input capture. A profile on an API key gets none of it.

## Builder decides

- The size row and the image recipe of the guest's sandbox.
- How the guest reads frames from the channel that the sandbox adapter gives its process.
- The names of the adapter files.

## Out of scope

- A provider that the 3 adapters do not reach. A new provider is a new adapter and a new `api`
  value.
- The web socket transport of the plan provider. Every request goes over plain HTTP.
- Structured output, which the `checker` role needs.

## Open questions

- **For the owner: may the provider package get an import zone in `guests/loop`?** A zone records a
  choice about architecture, so it needs the owner's word. The lean is yes, with the zone on the
  adapter files' package alone. Until then the builder imports the package only in `guests/loop` and
  adds no lint rule. [GEO-2978](https://linear.app/zgeoff/issue/GEO-2978)
- **For a measurement: does a Claude plan token work behind a stand-in?** The provider package picks
  the plan's request shape when the key holds a fixed marker, which is read from its code and not
  yet run behind a broker. Until then a `loop` profile on the Anthropic API takes an API key only,
  and the schema refuses `plan_login` with `api: anthropic-messages`.
  [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
- **For a measurement: does the guest behave the same in a real sandbox?** Both spikes ran the guest
  and the host as 2 processes on one machine. Until then the harness serves no role in a release
  build. [GEO-2979](https://linear.app/zgeoff/issue/GEO-2979)
