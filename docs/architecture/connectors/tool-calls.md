# Tool calls

The assistant can discover tools whose full descriptions and schemas are absent from the initial
model request. The host checks which tools the caller can use and what each call can start. The
assistant gets a result, a refusal, or a reference to work that can outlast the turn. The host
records calls separately from results and links an approved direct result to its original call.

```mermaid
flowchart LR
    A[Assistant] --> G[Guest]
    G --> E[Tool endpoint]
    R[Registry] --> E
    E --> D[Decision point]
    D --> S[Call record]
    E -->|Early result or refusal| S
    S --> T[Direct tool]
    S -->|Allow queued work| Q[Action queue]
    S ---|Commit a new proposal with its call| P[Action proposal]
    S -->|Refusal or early result| O[Result record]
    T --> O
    Q -->|Outcome or queued reply| O
    P -->|Pending reply| O
    O --> G
```

The guest is the program that runs the assistant in its sandbox. The registry resolves a tool name
to its schemas, declaration and implementation. The assistant can find a deferred tool through tool
search.

When you change tool discovery, execution or call records, trace the call in the diagram and code.

See [sandboxes](./sandboxes.md) for the route from guest to host, the
[decision point](../policy/decision-point.md) for policy checks, [approvals](../policy/approvals.md)
for proposals that wait for the user, and [actions](../core/actions.md) for work the queue runs.

## Registry

The server assembles the registry from nixie's definitions and live sources. The registry rejects
duplicate names among nixie's definitions. If a name appears in both a nixie definition and a live
source, the registry uses the nixie definition. At startup, the conversation rejects a configured
MCP server ID that would claim the first segment of a local tool's name, so a server wildcard has a
distinct namespace. See [MCP](./mcp.md) for which tools a connected server supplies.

Keep the schemas and declaration in agreement so the endpoint can check inputs and handle results
according to their sources. Use object schemas and match the source map to the top-level output
fields. The registry checks both at registration. For tools without preparation, match the execution
mode to the effects of the tool and its variants. The registry checks that they agree. A queued tool
can declare reading effects and set a queued effect in their place during preparation. For Zod
definitions, read the Zod schema to see what passes validation. The registry validates with Zod and
derives the advertised JSON Schema from the Zod schema.

## Deferred tools

Mark listed tools for deferral at the endpoint if they are outside nixie's preloaded set, including
tools from connected MCP servers. When a profile enables tool search, the assistant calls
`tool.search` to load a tool's schema. The host records the load in the transcript so a later
request can use the same schema. With tool search off, the assistant receives the available schemas
at the start. The host checks each call against the current scope and policy.

## The call's scope and result

The host binds the endpoint to a task. It uses the bearer token to select the endpoint's context or
a step's context. The host rejects requests with missing or revoked tokens before recording a call.
When the host stops a step, it revokes the step token and leaves the endpoint open. On each list or
call request, the endpoint resolves the tool list against the live registry and connection scope. A
server wildcard can match tools that the server exposes after work starts. A tool can become
unavailable after the guest lists it.

For calls outside that list, skip validation against the tool's schema so errors cannot reveal the
schema. For a listed tool, the host can end the call before checking policy if the input is invalid
or the tool refuses the call.

For a listed tool on the loop harness, check [covering skills](../core/definitions.md#covered-tools)
after input validation and before resolving arguments. When the assistant needs the instructions,
record the call and its result together. Skip policy, charges, proposals and queued work until the
assistant retries. Showing instructions leaves the task's call allowance intact.

When listing a tool, the endpoint can omit the connection argument if one connection is reachable or
require the caller to choose among several. Check resolved input against the connection pins because
the guest can pass a connection the pins exclude. If the check fails, skip destination reads,
clearance and preparation. Keep effects that require permission in execution because the tool can
return a result from preparation before the policy check. Recheck versions before execution because
a pin or declaration can change while the decision is pending.

When retrying a transient failure in a direct provider tool, use one time limit for attempts and
waits. The endpoint can return an action ID after waiting up to a limit for queued work. The
assistant can then continue while the queue still owns the work. When an ask verdict opens a
proposal, the endpoint returns the proposal's short ID. Nixie checks successful typed results
against the output schema. In a tool reply, nixie wraps the typed result as untrusted text when
every entry in its source map is untrusted. Mark untrusted fields in a mixed result.

Every result passes one size check, whichever route it takes: a direct call, an approved call, a
queued result or a stored direct result. When a typed result is longer than 200,000 characters as
JSON, nixie refuses it with an error that names the tool and the size and tells the assistant to
call the tool again for less, such as a later part or narrower arguments. Images do not count toward
the size, and nixie never cuts the JSON. A result this size would take a large share of any
configured model window, and the refusal lets the assistant recover with no help from the user, as
[Overflow](../core/conversation-turns.md#overflow) needs. Each tool that can return a long result
pages it or takes narrower arguments, so the refusal is the last guard and not the usual path.

An action that has already run, such as an approved call or a queued action that finished, is never
refused as failed, because the assistant would run it again. Its result reads as done, with a note
that it ran and its result is too long to show. The inbox applies the same limit where it shows the
stored result of a connector action. A message, such as a tool's error text, is cut at the same
length, with its full length at the end. A tool that cuts its own text, such as an MCP call, cuts
until the JSON of its result fits.

## The call record

Join a `tool_result` to its parent `tool_called` by record sequence. The host assigns a call ID and
keeps the assistant's tool-use ID when the guest supplies one. The host records any decision with
the call and stores the arguments and destinations as erasable data. Bind approval to the full
resolved action input because a tool can omit fields from the log. The host records sources
alongside the logged result and can store a different form from the reply. When a write depends on a
result record, use the same transaction so a refusal can replace the result without leaving
attachments from the original result behind.

Earlier recorded calls still waiting for a result count toward the cap for that tool in the same
task run. For calls that reach policy, check the cap in the call's transaction so concurrent calls
see earlier calls before execution.

If the host refuses a call before execution, it can commit the call and the refusal result together.
When a policy ask opens an action proposal, nixie commits it with the call before writing the
pending result, so nixie can find the proposal after a restart. Keep the check for a matching
proposal or approved action in that transaction, since an approval can arrive during the call. Nixie
appends the execution result to the original call after running an approved direct call. A call can
have several results. For queued work, read the action outcome.
