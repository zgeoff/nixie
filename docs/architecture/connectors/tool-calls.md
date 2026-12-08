# Tool calls

The assistant acts on the world through tools, and every call it makes to one of nixie's tools takes
one path on the host. The guest sends the call over its sandbox's own socket, and nixie checks the
call against the tool's schema, reads what only the host can read about it, asks the decision point,
and writes the call record, with the decision when the call got that far. Apart from one kind of
memory write, only a call that the decision point allowed or the user approved reaches the tool's
run handler or the action queue, though a tool's prepare step runs before the decision and can
answer the call itself. Each result record answers its call record, so the log holds each call that
the endpoint admitted, the refused and the invalid ones included, with what nixie decided and why. A
host read that throws an unexpected error ends the call before nixie writes any record, and an
unexpected error after the call record, such as attachments that fail to settle, leaves it with no
result.

```mermaid
flowchart LR
  guest[Guest] -->|socket and token| list[Tool list]
  list --> checks[Schema and host reads]
  checks -->|invalid or refused| called
  checks --> decide[Decision point]
  decide --> called[Call record]
  called -->|direct| run[Tool's code]
  called -->|queued| queue[Action queue]
  run --> result[Result record]
  queue --> result
  result --> guest
```

A tool's declaration lists its effects, such as read, send or spend, the arguments that name its
destinations, and where each field of its result comes from. A tool runs direct, inside the call, or
queued, as an action on the action queue. The decision point allows a call, denies it, or asks: an
ask holds the call until the user approves or declines it. An MCP tool's pinned form is the version
of its definition that nixie pinned, which a call runs under. A source supplies tools beside nixie's
own code, and the MCP proxy is the source the server passes in.

[The decision point](../policy/decision-point.md) owns the decision made before each call.
[Actions](../core/actions.md) owns the action queue that runs a queued call.
[Approvals](../policy/approvals.md) owns the proposal an ask writes, and
[spending](../policy/spending.md) owns what a paid tool charges.

## The registry

The registry holds nixie's own tools and each source's tools. When a source's tool has the name of
one of nixie's own, nixie's own tool wins. The registry reads a source's tool names again at each
read, so an MCP server's tools come and go without a restart.

The registry refuses a tool whose definition breaks any of these rules. For nixie's own tools the
refusal stops the server's start, and the MCP proxy hides a refused form and says why.

- The input schema is an object, so every call's arguments are named.
- A tool runs queued when an effect it declares reaches outside nixie or removes records for good,
  such as write, send, spend or delete, and runs direct otherwise. The one exception is a queued
  tool with a prepare step, which may declare any effects, because its prepare step can add the
  sending effect for some calls. Choose the effects first, and set the execution they give.
- The result schema is an object, each of its top-level fields has a declared source of content, and
  each declared source names a field. nixie shows and records a result by those sources, as
  [the call record](#the-call-record) says.
- A paid tool runs direct, and a fixed price is a whole number of millionths of a dollar above zero.

Each variant of a tool is held to the same rules under its own declaration. A call to a tool with
variants asks the decision point about `<tool>/<variant>`, so a rule on one variant leaves the
others alone. The proposal an ask writes names the variant, while the call record and the cap name
the tool.

The server builds a registry, with its own list of tools, for each place that looks up tools. The
tool endpoint, which runs every call a guest makes, an approved one included, and the action
runners' check before each attempt include the MCP proxy's tools. The policy check of an approved
call inside a task's step does not.

## A guest's tool list

Each guest that calls tools gets its own Unix socket and a bearer token, and nixie knows which
conversation, task or worker a call belongs to from the socket and token it arrives on, never from
anything the guest says, as
[decision 0020](../../decisions/0020-the-tool-route-is-a-channel-per-sandbox.md) records. Each step
of a task gets its own tokens, and nixie refuses each new request on them once the step stops, so no
call starts as a step that has stopped. [Sandboxes](./sandboxes.md) owns the connection that carries
the socket into the sandbox.

The guest's tool list names tools, or `<server>.*` for every tool an MCP server exposes. nixie
resolves the list against the registry's names at each listing and again at each call, so a tool
that registers after the start is listed without a restart. The same resolution leaves out each tool
held back by its connection's scope and each tool whose pinned connections are all forgotten.
[Connections](./connections.md) owns connections and pins.

A call to a tool outside the resolved list skips the schema check and every host read, and the
decision point denies it. The schema's errors would describe a tool the assistant was not given, and
a host read could reach a connection the call may not use.

## Loaded and deferred tools

nixie lists a short set of its own tools as loaded, and marks every other tool as deferred. The
Claude CLI's tool search then keeps a deferred tool out of the model's request until the model loads
it with a search, which keeps the request small when many tools are listed. Add a tool to the loaded
set only when most turns need it, or when the assistant must call it at once, such as
`turn.end_silently`.

The model finds a deferred tool by its search hint: the sentence of the group its name falls in, or
the description that the config gives its MCP server. A tool in neither has no hint, so give a new
family of tools a group. An MCP tool stays deferred even under the name of a loaded tool of nixie's
own, because the loaded set vouches for nixie's own tools only.

The deferral is a mark in the tool list alone, so nixie runs a call to a deferred tool the model
never loaded like any other call. An upstream outside Claude refuses the placeholder tool that the
tool search adds, so for a model profile outside Claude the conversation guest drops that
placeholder and every deferral mark from the outgoing request, though it can't add back a tool the
CLI left out.

## From a call to its decision

Before the decision point runs, nixie checks the input against the tool's schema, and the tool's
host reads fetch what the model cannot supply, such as the destinations a reply really reaches, the
deadline the provider sets, or the effects a prepared click adds when it turns out to send. Any of
these can end the call as invalid, as refused, or with a result a prepare step returns. Such a call
gets a call record with no decision and asks the user nothing, because a call that cannot run should
never wait for an approval. Every host read after the input's resolution runs only for a call within
the connections its guest's tool list allows, so none of those reads reaches a connection that the
decision point would deny at its scope stage.

The decision point reads what the host reads returned in place of the model's own claims. The action
hash covers the tool, the input, the destinations, the deadline, and the page or window a prepared
call expects, so an approval binds to the operation nixie checked. A decision point that throws or
runs past its deadline denies the call.

When a call's MCP tool moves to another pinned form, or its declaration to another definitions
snapshot, while the decision point decides the call, the call runs nothing, because nixie checked
its input and its decision against the form or snapshot it loaded. A call the decision point allowed
tells the assistant the tool changed, and a denied call returns its denial. An action already on the
queue gets the action runners' own check, which asks the user again when the form or declaration
moved, unless the decision point denies the action.

## Direct and queued tools

The one call that reaches a tool's run handler without an allow or an approval is a memory write
that an ask rule matches with no condition error, and that the memory tool does not hold as an
action: the memory tool runs, and holds the write as a proposal for memory, as
[memory](../core/memory.md) explains. An allowed queued call goes to the action queue, which can
still answer with an ask or an earlier decline. Otherwise the call waits a short, configured time
for the outcome. An action still open after the wait returns `queued as <action ID>`, and the
assistant hears the outcome later.

An ask writes one proposal and returns `Waiting for approval as <short ID>`. A call that still asks
and repeats an action waiting on the user writes no second proposal and reports the open one, and
one that repeats an approved action gets that action's outcome. A call that repeats an action the
user declined earlier in the same task run gets the decline back. An approved call of a direct tool
runs in a later step of the task that made the call, after the decision point checks it again, and
runs nothing when the stored tool, arguments, hash or pinned form differ from what the user
approved. An approved call writes a second result under the same call record, even when its budget
stops it from running.

A direct call the assistant makes to a tool that reaches a provider runs inside one time budget that
covers every attempt and every wait. nixie retries a failure that can clear, and never retries one
the provider billed, because a retry would pay twice. An approved call runs once, with no retry. A
paid call the assistant makes charges its budgets before the provider sees it, and credits them when
the tool returns an error or a refusal that the provider did not bill. The retries turn a throw into
such an error, so its charge is credited. A throw that escapes the retries leaves the outcome
unknown, so the charge stands.

A task run can cap the calls of one tool. The cap counts the calls recorded before this one in the
same task run, those still waiting for a result included, so of two calls made together only the one
recorded second can be denied because of the other. A call whose stored outcome is invalid, denied,
error or failed never counts, but a result that reports its own service's failure is stored as a
result, so it counts.

## The call record

Each result record names its call record as its parent. The call record keeps the input as the
decision point read it, or the part of it the tool records, and the destinations, when the call has
any, as erasable fields, so a forget destroys them, as [forgetting](../core/forgetting.md) explains.
The tool-use ID that the guest sends, when it sends one, joins the record to its turn.

The writes commit in groups that keep a crash from leaving half a decision:

- A call whose result needs nothing more than its record writes its result in the same transaction.
  A prepared call with attachments to settle is the exception: its result commits after them.
- A new ask commits with its call record and before its result, so a step that reruns after a crash
  before the ask expires finds it and asks no second time.
- A paid call the assistant makes commits its charge with the call record, and its credit with the
  result record. An approved paid call checks its budgets before it runs, and commits its charge
  with its result.
- What a tool writes beside its result commits in the result's transaction. When that write refuses
  the result, the result becomes an error, and any other error from it leaves no result.

A crash after the tool's code ran and before the result record committed leaves a call record with
no result. The cap counts such a call.

A tool can record less than it returns, such as the IDs of the entries it read, and its hidden
fields go to the record and never to the model. Before a result reaches the model or the log, nixie
cuts each value it holds as its own, such as a credential, out of the result's text, fields and
attachments, and leaves a marker in its place, as [credentials](./credentials.md) explains. The
images a tool returns skip that cut.

nixie checks each result a tool returns against the tool's output schema, and turns a result outside
it into an error. A result that reports its own service's failure skips the check, because it holds
that service's words. A result field with no declared source counts as untrusted. nixie sends a
result whose every source is untrusted as one block of text inside a tag marked untrusted, which a
random ID closes so the text can't close it early, and sends a result that mixes sources as
structured data, or as its JSON text when images come with it, and its tool marks its own outside
fields. Images go beside the text in either form. An error from a tool's code is recorded as
untrusted, because it can quote an outside service, but reaches the model as plain text without the
tag, except a queued failure of a tool whose errors hold outside text, which gets the tag.

## Messages between tasks

A task, the conversation among them, sends a message to another task with the `task.message` tool,
or a step sends it in its result, which the step's commit writes. Both kinds pass the same checks
and land in the receiver's inbox, which [tasks](../core/tasks.md) owns with the waits and wake-ups a
message opens. The receiving model reads each message inside a `<task-message>` element and never as
the user's words, because the user did not write it.

The send refuses a message it cannot deliver as asked and puts nothing in the receiver's inbox, such
as one to a finished task, one that replies to a message the sender never got, or one from a step
that no longer holds its lease. A refused message from a step's result leaves a refusal record on
the sender's thread, which keeps the receiver and the reason but no body. A step commit that finds
its lease gone commits nothing, its messages included.

Each message counts one hop past the step that sent it. A message past the hop limit still lands,
but wakes nobody. When the limit stops a wake the sender asked for, the sender's thread gets one
notice for each sending step and receiver, so two tasks that keep answering each other stop waking
each other at the limit, and the user sees why.

A message can carry on-behalf-of IDs: the event IDs of the user's messages that the sender cites as
asking for it. The send refuses an ID that names no message of the user's, but never checks that the
sender received that message. A task message gives the receiver evidence of the user's consent only
through those IDs: the receiving task's decisions read the on-behalf-of IDs of every task message in
its turn's opening batch, those that did not wake it included, and the decision point counts each
linked message only within an age limit. The conversation's decisions never read on-behalf-of IDs:
they read the latest user message in the turn's opening batch.
