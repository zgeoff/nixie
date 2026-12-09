# Tool calls

The assistant can discover tools without loading their full descriptions and schemas into the
initial model request. The host checks which tools the caller can use and what each call can start.
The assistant gets a result, a refusal, or a reference to work that can outlast the turn. The host
records calls separately from results and attaches later results to the same call.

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
    S ---|Commit together on a new policy ask| P[Action proposal]
    S -->|Refusal or early result| O[Result record]
    T --> O
    Q --> O
    P -->|Pending reply| O
    O --> G
```

The guest is the program that runs the assistant in its sandbox. The registry resolves a tool name
to its schemas, declaration and implementation. The declaration describes the tool's effects and
where its result fields come from. With tool search, a deferred tool stays available for discovery
while its full schema stays out of the initial model request.

When you change tool discovery, execution or call records, trace the call in the diagram and code.
Follow the rules for the parts you change.

See [sandboxes](./sandboxes.md) for the route from guest to host, the
[decision point](../policy/decision-point.md) for policy checks, [approvals](../policy/approvals.md)
for proposals that wait for the user, and [actions](../core/actions.md) for work the queue runs.

## Registry

The server assembles the registry from nixie's definitions and live sources. The registry rejects
duplicate names among nixie's definitions and gives those definitions precedence over sources. At
startup, the conversation rejects a configured MCP server ID that would claim the first segment of a
local tool's name, so a server wildcard has a distinct namespace. [MCP](./mcp.md) covers which tools
a connected server supplies.

Keep the schemas and declaration in agreement so the endpoint can check inputs and handle results
according to their sources. The registry requires definitions it registers to use object schemas and
a source map matching declared output fields. For tools without preparation, it checks that
execution mode agrees with the effects of the tool and its variants. A queued tool can declare
reading effects and add a queued effect during preparation. For Zod definitions, use the Zod schema
to reason about validation, since the registry derives the advertised JSON Schema from it and
validates with Zod.

## Deferred tools

The endpoint marks tools as deferred unless they belong to nixie's preloaded set, so tools from
connected MCP servers stay deferred. For Agent SDK profiles without request rewriting, the
conversation lists groups with deferred tools in scope. The endpoint can use group text or an MCP
server description as a search hint for deferred tools. Claude Code's `ToolSearch` loads selected
schemas in the guest for later model requests. For profiles outside Claude that use the request
rewriter, the guest strips Claude's placeholder and deferral field from the model requests it
forwards. A tool found by search faces the same call checks as a tool whose name the assistant
already knew.

## The call's scope and result

The host binds the endpoint to a run and uses the bearer token to select the run or step context.
Requests with missing or revoked tokens stop before the host records a call. Stopping a step revokes
its token while the run endpoint stays open. The endpoint resolves the run's tool list against the
live registry and connection scope for both list and call requests. A server wildcard can pick up
tools exposed after the run starts, and a tool can become unavailable after the guest lists it.

Skip schema validation for calls outside that list so errors cannot reveal the tool's schema. The
decision point refuses those calls. For a listed tool, invalid input or a tool refusal can end the
call before policy.

The listing can omit the connection argument for one reachable connection or require a choice among
several. Check resolved input against the connection pins because the guest can pass a connection
the pins exclude. If the check fails, skip destination reads, clearance and preparation. Preparation
can return a result before policy, so keep effects that require permission in execution. Preserve
the version checks around policy, since a pin or declaration can change while the decision is
pending.

A direct provider tool can retry a transient failure under one time budget for attempts and waits. A
queued tool can return an action ID after a bounded wait, so the assistant can continue while the
queue still owns the work. An ask that opens a proposal returns its short ID. A memory write can
instead get an ask verdict and handle it in its own gate. Nixie checks typed successes against the
output schema and wraps a typed result as untrusted text when its source map is wholly untrusted.
Mark untrusted fields in a mixed result.

## The call record

Join a `tool_result` to its parent `tool_called` by record sequence. The host assigns a call ID and
keeps the assistant's tool-use ID when the guest supplies one. A worker's calls take the call that
started the worker as their parent. The call keeps the decision when it has one, and stores the
arguments and destinations as erasable data. A tool can supply a separate form for the log, so bind
approval to the full resolved action input even when the record drops fields. A result can likewise
store a different form from the reply, with sources recorded alongside it. Writes that depend on a
result record can share its transaction, so a refused write can replace the result without leaving
its attachments behind.

Earlier recorded calls still waiting for a result count toward the cap for that tool in the same
task run. Keep the cap check in the call's transaction so concurrent calls see the earlier ones
before they execute.

A refusal before execution can commit with its result. When a policy ask opens an action proposal,
nixie commits it with the call before writing the pending result, so nixie can find the proposal
after a restart. Keep the check for a matching proposal or approved action in that transaction,
since an approval can arrive during the call. Nixie appends an approved direct call's execution
result under the original call. A call can therefore have several results, and for queued work you
can read the action outcome.
