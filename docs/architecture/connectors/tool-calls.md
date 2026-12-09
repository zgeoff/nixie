# Tool calls

The assistant asks nixie to call a tool and gets a result, a refusal, or a reference to work that is
still pending. The host decides which tools a caller can use and which work a call can start. The
assistant can discover a tool without loading its full description and input schema into the model
request. The host records the call separately from its result, so a pending reply can outlive the
turn that asked for the work.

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

See [sandboxes](./sandboxes.md) for the route from guest to host, the
[decision point](../policy/decision-point.md) for policy checks, [approvals](../policy/approvals.md)
for proposals that wait for the user, and [actions](../core/actions.md) for work the queue runs.

## Registry

The server assembles the registry in `apps/server/src/` from nixie's definitions and live sources.
The registry in `modules/tools/src/` rejects duplicate names among nixie's definitions and gives
those definitions precedence over sources. At startup, the conversation rejects a configured MCP
server ID that would claim the first segment of a local tool's name, so a server wildcard has a
distinct namespace. [MCP](./mcp.md) covers which tools a connected server supplies.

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
server description as a search hint for deferred tools. In `guests/conversation/src/`, Claude Code's
`ToolSearch` loads selected schemas for later model requests. For profiles outside Claude that use
the request rewriter, the guest strips Claude's placeholder and deferral field from the model
requests it forwards. A tool found by search faces the same call checks as a tool whose name the
assistant already knew.

## The call's scope and result

The host binds the endpoint to a run and uses the bearer token to select the run or step context.
Requests with missing or revoked tokens stop before the host records a call. Stopping a step revokes
its token while the run endpoint stays open. The endpoint resolves the run's tool list against the
live registry and connection scope for both list and call requests. A server wildcard can pick up
tools exposed after the run starts, and a tool can become unavailable after the guest lists it. The
listing can omit a sole reachable connection or require a choice among several. Keep the call-side
check because a guest can send an argument the listing did not offer.

The decision point refuses calls to tools outside the run's list. Such calls skip the tool's input
validation, so validation errors cannot reveal its schema. For a listed tool, invalid input or a
refusal from the tool can end the call before policy. After input resolution, the host skips
destination reads, clearance and preparation if the call fails the pin check. Preparation can itself
return a result before policy, so keep effects that require permission in execution. Preserve the
version checks around policy, since a pin or declaration can change while the decision is pending.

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
