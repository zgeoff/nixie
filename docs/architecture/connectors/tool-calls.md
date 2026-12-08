# Tool calls

A model loop reaches nixie's tools through a tool endpoint that serves the Model Context Protocol
(MCP), under [0003](../../decisions/0003-sdk-placement.md). The endpoint serves one tool run: the
conversation, one task or one worker run, which it knows by its run ID. The model loop runs inside a
sandbox, and the tools run on the host, so the endpoint is the one place where what the model asks
for meets what nixie lets happen. A call runs only after it passes the tool run's tool list, the
tool's input schema and the [decision point](../policy/decision-point.md), and nixie records the
call, its decision and its result in the [event log](../core/event-log.md). `modules/tools` owns the
endpoint and the tool registry. [Sandboxes](./sandboxes.md) covers the route a guest's connection
takes to reach the endpoint, and [actions](../core/actions.md) covers what happens to a call that
acts outside nixie.

## One endpoint per run

Each tool run gets an endpoint of its own: a Unix socket of its own and a bearer token. The socket a
connection arrives on decides its tool run, and the token is a second check. The sandbox adapter
relays every guest connection to the socket of the tool run that owns the sandbox, so a guest never
picks its tool run, whatever it claims. A request with any other token, another tool run's included,
gets a 401, except a live step token of the same tool run, which the next paragraph describes.
Stopping an endpoint revokes its token, closes every open stream and removes the socket, and an
endpoint started again for the same run ID gets a fresh token. A task's endpoint can serve several
of its task runs, so a task run that pins another version of its definition gets a new endpoint, as
[the task of a definition](../core/definitions.md#the-task-of-a-definition) describes.

Each turn of the conversation is a task step, and a runner works on a step only while it holds the
step's lease, as [steps](../core/tasks.md#steps) and
[the claim path](../core/leases-and-restart-sweep.md#the-claim-path) describe. The conversation's
guest therefore reaches its endpoint with a step token in place of the tool run's token. The
endpoint issues a step token for each turn and revokes it once the turn ends, and every call that
arrives with it carries the identity of the turn's step: the step key, which identifies the step in
the log, and the generation of the step's lease. Each call carries the key of the conversation
session the turn runs on too, which a tool that keeps something for one session, such as the web
fetch tool's links, keys its rows by.

A runner that takes over an expired lease runs the same step at the next generation, so the guest of
the step it replaced keeps a generation that no longer matches the lease the task holds now. The
action queue checks that identity against the current lease, as
[actions](../core/actions.md#queuing-a-call) covers. A call under the tool run's own token carries
no step identity, so a guest that holds only that token can run direct tools but never queue an
action.

The endpoint answers each request with a new instance of the MCP SDK's low-level `Server` class,
never its high-level `McpServer` class. `McpServer` answers a call to a tool it does not list by
itself, and such a call must still reach the decision point, so that the decision point denies it at
its scope stage and the denial is recorded. The endpoint passes each chunk of a response stream to
the guest as the server writes it, because Claude Code waits for the server's acknowledgement on the
listen stream before it lists tools. The listen stream is the long-lived request on which an MCP
server sends messages of its own, and a relay that buffered it would delay the start of every model
loop. The socket has no idle timeout, because a listen stream stays open for the guest's whole
session.

## Deferred tools

Every tool a request carries costs tokens on every call, so the endpoint lists most tools as
deferred. The `tools/list` of a run marks each tool with `_meta['anthropic/alwaysLoad']: false`,
unless the tool's definition sets `loaded`. The module that builds a tool sets `loaded` on it, so
`modules/tools` names no feature's tool. 19 tools set it: the memory, notebook, log, skill, time,
web fetch, search, reminder-setting, task-messaging and turn-ending tools that most turns need, and
`call.hang_up`, so a call ends with no search first. A tool that a connected MCP server exposes
stays deferred, even under the name of a loaded tool.

On every profile, Claude or not, the guest gives the CLI the `ToolSearch` tool, which turns on tool
search. The CLI then leaves each marked tool out of the request's `tools`, and names it in a note to
the model. The model loads a tool by searching for it, and the tool joins the request in full from
the next call on. The model calls it through the endpoint as before, so the scope check and the
decision point see the same call. A turn with no tool server gets no `ToolSearch`, because it has no
tool to load. On a profile outside Claude, the
[request rewriter](../core/conversation-turns.md#the-request-rewriter) drops the placeholder tool
that the CLI adds for the deferred tools.

Each deferred tool also carries `_meta['anthropic/searchHint']`, the line of its group in the
prompt, which the CLI ranks a search by and never shows to the model. A tool that sits in no group
has no hint, and an MCP tool has one only when its server has a `description` in the config.

## A tool definition

The registry refuses a tool definition that breaks one of its rules. A definition holds the name,
the description, the input and output schemas, the effect declaration, how the tool runs, its code,
and the optional hooks and fields that `ToolDefinition` in
[`types.ts`](../../../modules/tools/src/types.ts) lists.

A tool of nixie's own declares its input and its result as one Zod schema each, and `defineTool`
builds the definition. The `run` of such a tool receives the input as the input schema parsed it,
with each default filled, so it parses nothing itself. The registry's check and `resolveInput` read
the input as the model sent it. Every later step reads the input that `resolveInput` returns, which
can hold a connection ID it added: the hooks `resolveDestinations`, `clear`, `prepare`,
`resolveDeadline` and `resolvePolicyFacts`, the action hash and the queued action. These read it
unparsed, with no default filled. The decision reads that input too, unless `resolvePolicyFacts`
returns arguments in its place. When `prepare` reads an amount, the decision reads it in the
argument that the declaration names as the amount. When `resolveInput` changes the shape of the
input, such as by swapping a name for an ID, declare the shape that `run` receives as `runInput`,
through `defineResolvedTool`.

The registry derives the JSON Schema that the model reads from each Zod schema, once, when it
registers the tool, and keeps it beside the definition. It checks each call's input and each result
against the same Zod schema, and writes an error in the words of the JSON Schema checker:
`data/<path> <rule>` entries joined with `, `, a `*` for a key the schema does not declare, and a
count in code points for a limit on length. A tool whose schemas exist only as JSON Schema, such as
a proxied MCP tool, is a `JsonToolDefinition`, and the registry checks it with the JSON Schema
checker.

For the rules that Zod cannot state the way a JSON Schema does, use the helpers `uniqueItems`,
`propertyCount`, `requireKeys`, `forbidKeys`, `choiceText` and `trueOnly` in
`@heynixie/tools/definition`. Write a whole number with `wholeNumber` and a date-time with
`dateTimeText`, never Zod's own `z.int()` and `z.iso.datetime()`. Zod's own forms check narrower
rules than the JSON Schema that the model reads: `z.int()` stops at the safe-integer bounds, and
`z.iso.datetime()` refuses a lower-case `t`.

In the effect declaration, list what the tool does, such as read, send or spend, and give each field
of the tool's result a source of content, the origin of what the field holds: the user's own words
(`owner`), the user's own data (`owner_data`), or `untrusted` content.
[Effects and declarations](../policy/decision-point.md#effects-and-declarations) covers the
declaration. The registry enforces these rules:

- A name appears once.
- The input schema and the output schema both describe objects.
- Every top-level field of the output has a source of content in the declaration, and every declared
  source names a field.
- A paid tool sets `priceMicros` as a number or as a function of the input, and can set a `check`
  that returns a refusal before anything is charged. A result with a `refusalCode` credits the
  charge unless it sets `billed`. [Paid tools](../policy/budgets.md#paid-tools) covers the charge.
- A tool can set `prepare`, which the endpoint calls with the input before the decision. It returns
  the destinations of this call, which replace the declared ones, and effects, which join the
  declared ones, or a result that ends the call. An approved call runs it again and returns
  `changed` when the destinations differ.
- A tool whose effects reach outside nixie, such as a write or a send, runs queued as an action.
  Every other tool runs direct, a paid tool included, because a paid tool charges its budget inside
  the call. The author sets `execution`, and the registry refuses a value that the declared effects
  don't give, except a queued tool whose `prepare` adds the queued effect. A read retried after a
  crash repeats nothing, so it can run inside the turn.

The model sees each listed tool's name, description and input schema, and nothing else, because
Claude Code shows the model only those three fields. The output schema and the declaration therefore
stay in the registry. The tool's `_meta`, its MCP annotations and its output schema reach Claude
Code in the tool list and never reach the model. That holds on the in-process transport and on
Streamable HTTP servers built on either major version of the MCP SDK.

Tool text can use the variables `{{ owner.name }}` and `{{ owner.nameAtSentenceStart }}`, the same
two paths that the prompts fill from the config's `owner.name`. The registry fills them once, in the
description and in each field description of the input schema, when it registers a tool of nixie's
own. It leaves a `const`, an `enum` and the other values a schema holds as data as written, and a
backslash before `{{` keeps the braces. Tools that a source supplies, such as the tools of an MCP
server, pass through as written, and a `{{` in their text neither fills nor throws. A path the
registry holds no value for stops the server at startup. A test starts nixie with every feature on
and checks the text of each tool: every input field, in a `$defs` entry too, has a description that
is not blank, and no text says "the owner" or "the user". An exemption list in
[`tool-text-exemptions.ts`](../../../apps/server/src/test-utils/tool-text-exemptions.ts) holds each
tool, field and rule that fails today, and an entry leaves it when its text passes.

### Tool names

The Agent SDK shows the model each tool under its SDK name: `mcp__nixie__`, then nixie's own name
with each character outside `a-z`, `A-Z`, `0-9`, `_` and `-` replaced by `_`. So `code.run` shows as
`mcp__nixie__code_run`. The tool list of a task run may name a tool either way. When the task run
starts, the endpoint maps each name to the registered name, and lists each tool once. The model then
sees each tool under its SDK name, as for any other tool. A name that no registered tool has, as its
own name or its SDK name, stays out of the tool list, and the endpoint logs the warning
`tools.run_tool_unknown` with the run ID and the name.

Name each tool `<service>.<action>`, with the service in the singular and the action in snake_case,
such as `memory.recall` and `calendar.create_event`. A test fails a tool whose name breaks that
form. To rename a tool, add its old and new names to `renamedToolNames` in `modules/tools`. A tool
list, a connection's pin or a queued action that holds the old name, or its old SDK name, then
reaches the renamed tool. A rule, a task definition or an effects override in the definitions repo
keeps working with the old name: the parse step puts the new name in its place, and logs the warning
`definitions.tool_renamed` with the file, the old name and the name to write. The parse step never
rewrites a condition that compares `tool` to an old name. It logs `definitions.tool_renamed` with
the rule's ID, so the user can fix the condition.

## The call steps

Each call runs through five steps in order:

1. The endpoint checks the input of a listed tool against its input schema. An input that breaks the
   schema never reaches the decision point.
2. It asks the decision point, with the tool run's tool list.
3. It records the call with its decision, before the tool runs.
4. It runs an allowed direct tool, or passes an allowed queued call to the action queue and waits a
   bounded time for its outcome.
5. It checks a typed result against the output schema, and records the result.

A tool missing from the tool run's list skips the schema check, and the decision point denies it at
its registry or scope stage, the first two of [its stages](../policy/decision-point.md#the-stages),
so the model receives the denied outcome. The schema errors of an unlisted tool would otherwise show
the model that the tool exists and what it takes. The action queue is an interface that the tools
module declares and its caller passes in, so tools never imports actions.

A typed result reaches the model as structured content with no content blocks, and every other
outcome as one text block. A result with images, and a result whose fields are all `untrusted`, are
the 2 exceptions, which the paragraphs after the table cover. Claude Code serializes structured
content as JSON for the model and drops any content blocks beside it, so a tool cannot send the
model a typed object and a different text rendering of it:

| Outcome           | What the model receives                                             | Error |
| ----------------- | ------------------------------------------------------------------- | ----- |
| Allowed, direct   | The tool's typed result                                             | No    |
| Allowed, queued   | The action's typed result once it is done                           | No    |
| Queued, not done  | The action ID, once the wait runs out                               | No    |
| Queued, failed    | The action ID and its reason                                        | No    |
| Proxied, refused  | The server's reason inside `tool-result` markers                    | Yes   |
| Denied            | The decision point's sentence                                       | Yes   |
| Asked             | "Waiting for approval as `<shortID>`", with the proposal's short ID | No    |
| Invalid input     | The schema errors                                                   | Yes   |
| Tool error        | The tool's message, or what it threw                                | Yes   |
| Connector failure | One JSON object that holds a connector error code                   | Yes   |
| Result off schema | A refusal with the tool's name                                      | Yes   |

A direct tool can return images beside its typed result, and the model then receives content blocks
in place of structured content: the typed result as JSON in one text block, then one image block for
each image. The result record holds the typed result alone, so an image's bytes never reach the log.
Claude Code also saves each image to a file in the session's config directory, which a
[forget](../core/erasable-fields.md#removing-a-key) removes with the rest of the session state.

A typed result whose fields are all `untrusted` gets no structured content either. The model
receives it as one text block inside `tool-result` markers, then one image block for each image.
[Calls and results](mcp-proxy.md#calls-and-results) in the MCP proxy doc covers the markers.

A tool that queues can declare `resolveDeadline`, which the endpoint calls when the call arrives to
read the time after which the effect must not start. An error from it ends the call with the Invalid
input outcome, with that error as the message. The deadline joins the action hash and the call
record, and [actions](../core/actions.md#deadlines) covers what it does.

A [connector](../../glossary.md#connectors-and-sandboxes) declares how an unknown outcome of its
actions is settled: a retry under the same idempotency key, a check with the provider, or nothing,
which sends the outcome to the user. The test build's 3 send tools, `test.send`, `test.send_keyed`
and `test.send_checked`, declare one each, so the crash tests cover every path.
[Actions](../core/actions.md#reconciling-an-unknown-outcome) covers the paths.

The model reads a failed or unknown action as a result, never as a tool error, because the call was
allowed and the action ran. The one exception is an action of a proxied tool: when it fails, is
cancelled or ends with an unknown outcome, the model receives the reason as an error inside the
`tool-result` markers, as [calls and results](mcp-proxy.md#calls-and-results) in the MCP proxy doc
covers.

## A failed direct call

A direct tool that sets `reachesProvider` calls a provider. The Google tools that read, the search
tool, `web.fetch` and `image.draw` set it. A call of such a tool fails in one of 4 places: the
connection is gone, the fetcher refuses the request, the provider sends no answer, or the provider
answers with an error. The tool reports the failure as a connector error code in the `failure` field
of its error outcome, and the endpoint decides whether to try again and what the model reads.
**Why:** every connector then retries and reports in the same way, and no connector can send the
provider's text to the model uncapped.

The connector error codes are the only codes a connector's failure carries:

| Code                     | Meaning                                                                                                 | Retried |
| ------------------------ | ------------------------------------------------------------------------------------------------------- | ------- |
| `rate_limited`           | The provider's quota answer, with its retry time when it gives one                                      | Yes     |
| `failed`                 | The provider answered with a server error or an answer nixie cannot read                                | Yes     |
| `refused`                | The provider refused, such as a bad request or a missing permission                                     | No      |
| `no_answer`              | The provider sent no answer, or the call ran past its time budget                                       | Yes     |
| `fetch_refused`          | The fetcher refused the request, so it never reached the provider                                       | No      |
| `connection_unavailable` | The call names a connection that is forgotten, missing or needs consent, or none while several are live | No      |

A tool maps a Google or Kagi answer in the same way: a 429, or a 403 whose structured reason is a
rate limit, is `rate_limited`, a 5xx is `failed`, and any other status is `refused`. A rate-limit
word in an error's message never counts, only the structured reason. A 2xx answer that is no JSON
the tool can read is `failed`. A `Retry-After` header counts as seconds or as an HTTP date measured
from the `Date` header of the same answer, or from nixie's own clock when the answer has none, and
nixie keeps at most a day of it. The tool never throws for a failed answer. A throw from a tool with
`reachesProvider` counts as `no_answer`, and a `CredentialRefusalError` from the fetcher counts as
`fetch_refused`.

The endpoint tries again inside one time budget per call, which covers every attempt and every wait.
A call makes at most `retry_attempts` attempts within `retry_budget_ms`, which
[the configuration](#configuration) sets.

- A `rate_limited` failure that carries a retry time waits that time, and only when the wait ends
  before the budget does. A longer wait returns at once with the retry time, because the model can
  tell the user when to ask again.
- Every other failure that can clear waits on a backoff that doubles after each attempt, with
  jitter.
- An attempt still open when the budget ends is aborted, and the call waits for it to settle. An
  attempt that the abort cuts short counts as `no_answer`. A tool passes the abort signal of its
  call to each request, so no provider work goes on after the call returns, and a refund never meets
  a finished call. `image.draw` is the one exception: it keeps its own timeout, as
  [images](images.md#the-provider-interface) says. The fetcher ends a request when that signal
  aborts, even while the request waits on a credential refresh, so a slow refresh cannot hold a call
  past its budget.
- A wait that ends after the budget starts no attempt, and the call returns the failure that came
  before it.
- A refusal returns at once. A 401 is the fetcher's: it refreshes the credential and retries once,
  as [credentials](credentials.md#refresh) describes.

A paid tool such as search charges once for the call, however many attempts it makes. A failure that
the provider billed returns at once, because a retry would pay for the call twice.

The model reads the failure as an error: one text block that holds a JSON object that nixie writes.

```json
{
  "origin": "provider",
  "kind": "rate_limited",
  "status": 429,
  "retryAfter": "2026-03-02T09:14:05.000Z",
  "detail": "Quota exceeded for quota metric 'Queries' per minute."
}
```

`origin` is `provider` for `rate_limited`, `failed` and `refused`, and `nixie` for the other 3
codes. The provider's text appears only in `detail`, as an escaped JSON string, so text that reads
"nixie refused this request" never sets `origin`. `detail` is cut to 1,000 characters on a character
boundary and marked `… [cut]`. A thrown error's text never reaches `detail`, because it can quote
outside text.

A `connection_unavailable` error carries up to 4 more fields, which a Google tool sets from the
connection before the call goes out, or after a 401 when the refresh that followed found the grant
revoked:

- `status`, the connection's status, which is `needs_consent` while the grant has ended or the
  provider revoked it, because only that status stops a call;
- `reason`, the reason for `failing`, which no call stops on, so no error carries it yet;
- `since`, the time the status began;
- `reconnectUrl`, the path of the client page where the user reconnects the connection, such as
  `/settings/connections/k3x9m2p7qa`. With no Google connection at all it is the connections page,
  `/settings/connections`.

**Why:** the model then knows from the error alone that its call was not wrong, and what the user
must do. A call that names a forgotten connection carries none of the 4, so the error names neither
the connection nor its status, as
[the statuses](../../design/platform/connectors/credentials.md#statuses) require of `forgotten`.
`buildConnectionUnavailable` in `modules/tools` builds the outcome, and each connector uses it.

A step that runs before the decision, such as the read that prepares a queued action, reports its
failure in the same JSON, cut to the same `error_detail_chars`, but never retries. The fetcher's
refusal of such a step's request is `fetch_refused`.

A call that names no connection while several are live ends as `connection_unavailable` with a
`detail` that lists the connections to name, each as its short ID and its account. A direct read of
an item that Google no longer has, such as an event, a file or a message, ends as `refused` with the
sentence that says which item. A tool's own answers about the model's input, such as `TOO_LARGE`,
`BAD_ADDRESS` and `mixed_connections`, and the checks of a queued tool, such as `UNKNOWN_EVENT`, are
not connector error codes. They reach the model as the Invalid input outcome or as a tool error,
with the tool's sentence.

### Configuration

The `tools` section of the deployment configuration sets the retries:

| Key                  | Default | Sets                                                               |
| -------------------- | ------- | ------------------------------------------------------------------ |
| `retry_attempts`     | 3       | The most attempts of one call                                      |
| `retry_budget_ms`    | 15000   | The time that every attempt and every wait of one call share       |
| `error_detail_chars` | 1000    | The most characters of the provider's message that reach the model |

## Records

The call record holds a random call ID, the tool run's ID, the model's tool-use ID and the tool,
with the input in its [erasable fields](../core/erasable-fields.md). The guest sends the tool-use ID
with every call, in the MCP `_meta` key that its
[harness record](../core/model-profiles.md#harnesses) names, so a call's record joins to the model's
turn. A call from a guest whose harness names no key holds no tool-use ID. The result record holds
the outcome, the action ID for a queued call, and the source of content of each result field, with
the result or the message in its erasable fields. Both records sit on the tool run's
[thread](../core/event-log.md#what-a-record-holds) and carry one
[snapshot hash](../core/definitions.md#the-snapshot-hash), taken once per call, so a replay reads
the decision under the definitions that were in force for the call. The call record's plain payload
holds the model ID and the profile's ID that the tool run started with, because the call is model
output ([model profiles](../core/model-profiles.md#records-of-model-output)). The result record's
parent is the call record.

The result record's source of content is the least trusted source among its fields, with `untrusted`
the least trusted, then `owner_data`, then `owner`. A message that repeats text the model chose
counts as untrusted: the schema errors, and a registry or scope denial with the tool's name. A
tool's error and an action's failure count as untrusted too, because they can quote what an outside
service said. nixie's other messages, such as a rule's deny sentence, count as the user's own data.

Each record's erasable fields sit under that record's own key, and a forget destroys a key to make
what it guards unreadable. Some text in a call is guarded by the key of another record, such as a
memory item's text. When a tool's input or result repeats such text, a copy in the call's records
would stay readable after a forget destroyed the other record's key. Such a tool therefore gives
each of its records a form of its own, which leaves that text out. The model reads the whole result
either way. The memory tools use these forms, and
[the memory store](../memory/store.md#the-models-tools) covers what each one records.

The call record of a tool with such a form also keeps the arguments that the decision read, under
the call record's own key, so a replay decides on them and an action proposal hashes them whole.

The erasable fields of a result record hold the `result` or the `message`. They also hold a tool's
`hidden` object when the tool sets one with at least one property: values the server records and the
model never reads. `hidden` sits beside the `result`, or beside the `message` of an error the tool
returns, and nowhere else. The model reads back the `result` or the `message` alone, through the
reply, [`log.read`](../memory/context.md#reading-the-log) and `moment.read`. A forget erases
`hidden` with the record's other fields. The [search](./search.md#what-the-result-carries) tool
records each search's cost there. The [moment tools](../memory/moments.md#the-tools),
`memory.recall` and the `proposed` result of the 4 memory write tools, `memory.remember`,
`memory.edit`, `memory.retire` and `memory.pin`, record the UUID behind each short ID of their
result there, under `hidden.uuids`, so the stored result shows short IDs only. The
[notebook tools](../memory/notebook.md#the-tools) do the same, and each also leaves its free text
out of the call record, so a forget of a note leaves no readable copy in a tool's records.
