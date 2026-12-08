# Sandboxes

nixie runs each of its own model harnesses in a sandbox, as well as each program that loads a web
page, runs the assistant's code, draws a picture or drives the assistant's desktop. The tools, the
credentials and the records stay on the server. A sandbox reaches nixie through the frames its guest
program writes on its standard output, and through the tool route, a connection that the sandbox
adapter opens for that sandbox alone. The design treats every sandbox as hostile. On imp, nixie
learns whose tool call it is from the connection the call arrives on, and ignores what the guest
claims. A guest holds a placeholder for each credential, and the broker adds the real value on the
way out.

A sandbox adapter runs sandboxes on one runtime. imp, a microVM runtime whose daemon is impd, is the
adapter in every release. The test sandbox runs each guest as a local process with no isolation, and
only a test build holds it. A guest program is a program nixie starts in a sandbox, such as the
conversation guest, the fetcher or the render program. The broker is impd's proxy, which holds each
secret under a name and adds it to the requests that a sandbox's grant allows. A grant gives one
sandbox one secret, for one host. A sandbox's egress is the set of addresses it may reach: none, a
list of hosts, or the public internet.

[Credentials](credentials.md) owns how a credential becomes a broker secret and how its name is
chosen. [Tool calls](tool-calls.md) owns what happens to a call once it reaches the tool endpoint.
[The model gateway](../policy/model-gateway.md) owns the count of model requests per sandbox.
[Outbound requests](outbound-requests.md) owns the address checks of the fetch and computer
sandboxes, which have public egress. [Tasks](../core/tasks.md) owns restart recovery, and this doc
owns which sandboxes its sweep keeps. [Forgetting](../core/forgetting.md) owns the erasure that
destroys some of them.

## Kinds of sandbox

A sandbox's kind sets its egress, whether it may hold a model grant, and whether it has a tool
route. The core kinds follow 3 patterns:

- A model loop, which is the conversation, a worker or the checker, has no egress, holds at most the
  model grant, and has a tool route, except the checker, which calls no tool.
- The fetch and computer sandboxes have public egress, no grant and no tool route.
- A code run has no egress, no grant and no tool route.

Build every spec through the spec builder in `modules/sandbox/`. The builder alone sets the tool
route from the kind and drops a model grant that the kind does not allow. The adapter's spec check
never refuses a grant because of its kind when the kind has no egress, nor a tool route on a kind
without one, so a hand-built spec can carry both.

A sandbox with public egress never holds a grant, because a guest that reaches any address could
send the credential's use anywhere. A sandbox with allowed egress holds a grant only when a feature
marks its kind so, and only the coding feature marks one.

nixie parses stored specs long after it wrote them, such as when the sweep reads each live sandbox's
grants, so a stored spec must still parse while its feature is off and after a downgrade. A kind
that a feature adds stays listed while the feature is off, and the kinds that the computer replaced
still parse. A new use borrows an existing kind whose rule fits, as the render sandbox takes the
code run's kind, so the previous release can read its stored spec.

## The sandbox record

The [event log](../core/event-log.md) folds the adapter's create, sleep, wake and destroy records
into one row per live sandbox, which holds the sandbox's spec and its owner. A read or a list finds
a sandbox only through its row.

The imp adapter writes the created record before it asks the runtime for the sandbox, so no imp
exists without a row, and the restart sweep can find one that a crash left half made. When the
create fails, the adapter removes what it made and records the destroy. When that removal fails too,
the row stays, so a later sweep can retry it.

A row never proves that the sandbox exists: a host can lose an imp with no destroy from nixie, and a
restore can replace the test sandbox's folders. Each read and each list checks every row against the
runtime, records a missing sandbox as destroyed, and leaves it out.

A sandbox's disk can hold the user's text, such as the conversation's transcript, which a forget or
a reset must be able to destroy. nixie therefore refuses to create a sandbox on an impd that cannot
leave an imp out of its backups. A read can hand back a sandbox marked retired, which still runs.
imp marks a sandbox retired when impd backs it up, or when one of its grants no longer works, such
as after a credential rebind revoked it.

A caller that keeps a sandbox across steps or restarts, such as the conversation, the checker or the
computer, reuses a listed sandbox only when it is not retired and its spec equals the one the caller
would build now. A task that still holds its sandbox's ID checks only that the sandbox holds the
task's current model grant, so it can keep a retired sandbox.

Each sandbox ID is random and short, because it is also the imp's name and must fit imp's limit on
names.

## The tool route

```mermaid
flowchart LR
  guest[guest program] -->|request with bearer token, to a loopback port in the imp| forward[reverse forward of the imp]
  forward -->|Unix socket| endpoint[tool endpoint of the task]
  endpoint --> call[tool call]
```

The imp adapter opens a reverse forward for each sandbox with a tool route: a port inside the imp
that impd carries out to the host and binds to that one imp, so every connection through it comes
from that sandbox. The adapter connects the forward to the Unix socket of the conversation, task or
worker run that owns the sandbox, and the guest has no say in which. The imp has no network route to
the host, because a firewall rule that let it reach the tool endpoint would open the whole host
address, impd included.
[Decision 0020](../../decisions/0020-the-tool-route-is-a-channel-per-sandbox.md) holds the reasons.
An adapter for another runtime must give each sandbox that calls tools a connection bound to that
sandbox, or run no kind that has a tool route.

The tool endpoint opens one socket for the conversation, one for each started task once the task
acquires a sandbox, and one for each worker run, so a worker run's sandbox gets only the tools that
the worker run was given. The endpoint creates a missing sockets' folder that only nixie's user can
open, and leaves the access of a folder that already exists. Each socket's name is a hash of the
writer epoch and the ID, so an older nixie process that stops never removes the socket of a newer
one.

Each endpoint accepts its own run token and a token for each step it started, and refuses any other.
On imp, the route confines a guest to its own socket, so a token learned from another task opens
nothing. Every token stops working when its endpoint stops, so an endpoint started again for the
same task refuses an old token.

- The conversation and task guests use a step token for each turn, which stops working when the step
  ends. A call under it carries the step's identity, so a write that the step's lease guards can
  refuse a call from a step that lost its task.
- A worker guest gets the run token, because a worker run is one turn.

The forward closes when the imp sleeps, which a task's imp does on release only when it suspends to
memory. The forward opens again when it wakes or before any command runs in it. impd can start an
idle sleep between the forward's open and a command's start, so the adapter opens the forward once
more after the command starts.

The test sandbox relays the route through a port on the host's loopback, which any local process can
reach, so the binding of a connection to one sandbox holds only on imp.

## Grants

A grant pairs a broker secret with the one host it covers, and the guest's environment holds a fixed
placeholder in the credential's variable. The broker replaces the placeholder on requests to that
host, so no broker-managed credential value is ever in a spec, a frame, a guest's environment or a
record.

Before it creates an imp, the adapter checks that impd holds each grant's secret and that the secret
covers the grant's host and no other. Without the gateway, a grant that lists paths reaches only
those paths, as every harness grant does, and a stored grant with no list of paths gets no path
filter. When the model gateway counts requests, every grant must name a gateway route, which is the
ID of the model profile it uses, and hold a secret that sends to the gateway. The adapter limits the
grant to the path of its own sandbox and route, so the gateway knows which sandbox sent each
request. A sandbox whose grant lacks that path filter, or whose secret sends anywhere but the
gateway, is retired.

The adapter records that it started to install a secret before it installs it in the broker, so a
crash between the two leaves a name that the cleanup can find. A secret the broker held before the
grant, such as a key the sandbox host keeps, gets no such record and no install.

After each destroy and in the restart sweep, nixie removes each broker secret that its records show
it installed or granted from a credential reference. The cleanup keeps these names:

- a name that a live sandbox's row grants;
- a name that the config's host-held profiles give;
- a name this process added, because a runner caches a grant and may use it again after its last
  sandbox goes.

A removal that fails is logged and left for the next cleanup.

A failed create takes its grants' names out of this process's added names, so the cleanup removes
each one that nothing else keeps, and the caller grants again on its next try. A create runs outside
the queue that orders adds and removals, so a failed create can drop the added name that another
create still needs before its row is recorded.

## The wire

A guest program speaks to the server in frames on its standard input and output, each a 4-byte
length followed by one JSON message. The wire library in `libs/wire/` holds the schema of every
message, and it is the one place both sides share, because a guest package depends only on
libraries. A code run's program and the adapter's own file commands speak no frames, and run as
plain commands with their output capped.

The server treats every guest frame as untrusted input, and each reader validates the messages it
consumes. The frame decoder refuses a claimed size past the cap before it allocates the frame's
buffer, and the stream reader then stops the guest, so a guest cannot make the server allocate one
huge frame. Raise a cap only with a reason that holds for the largest message a hostile guest could
claim to send.

The server encodes every frame of the harness turn protocol through one encoder, which throws before
it writes any bytes when the harness lacks a frame or a field, such as a live message or a resume
point. Send each new kind of turn frame through that encoder, and give it a capability when not
every harness supports it.

On imp, a stopped guest gets a SIGTERM, and impd kills its processes after a grace period. When a
command outlasts the kill, the adapter closes its connection, so a command that nixie asked to stop
never holds the server's caller. Any other command holds its caller until it ends.

## Destroy and the restart sweep

A destroy closes the route, removes the imp, deletes the row and then runs the secret cleanup. When
the gateway counts requests, a sandbox keeps its count until its destroy succeeds, because a sandbox
whose destroy failed may still run. nixie then tries once to remove the count, and only logs a
failure, because no row is left to retry it from.

Every sandbox belongs to one owner, such as the conversation, a task, a worker run, a code run, or a
fixed role like the checker, the computer, the fetcher or the render program. Each cleanup destroys
every sandbox of the owner it cleans, so two callers must never share an owner. A worker run's
sandbox belongs to the worker run's own ID, never to the task that called it, because the task's
cleanup would destroy it mid-call. A second fetch service in one process needs an owner of its own.

- A task's cleanup fails while one of its sandboxes remains, so the next sweep tries again.
- The fetch and render sandboxes last one use each. After a create or a destroy fails, each destroys
  its owner's leftovers before its next create, so a failure on the last use can leave a sandbox for
  the restart sweep.
- A forget destroys the sandbox of each code run whose text it erases before it deletes the text's
  key. A code run whose sandbox was still being created tries to destroy it on arrival, retries
  until the destroy succeeds, and runs nothing in it.

The restart sweep destroys each recorded sandbox whose owner it does not keep. It keeps the
conversation, the checker, the computer and the desktop owners that the computer replaced, each
fixed task of a runner that keeps sandboxes, and each open started task whose runner keeps
sandboxes. A worker run, a code run, a fetch or a render that a restart cut short therefore loses
its sandbox. When you add a sandbox that must outlive a restart, add its owner to the kept list.

When the release names its images, the sweep also destroys a kept sandbox on an image the release no
longer holds. The conversation's and the computer's sandboxes, the replaced desktop owners included,
are the exception, because each moves its own state to a sandbox on the current image: the computer
keeps the old ones until a copy of the desktop's folders succeeds, and the conversation tries to
destroy the old one even when every copy of its session files fails. A destroy that fails is logged
and its row stays, so the next sweep retries it while the sandbox still qualifies.

A server reset tries to destroy every recorded sandbox of the active adapter, and refuses to wipe
the log when any destroy fails, because a sandbox that outlived its records would keep the
conversation's transcript with nothing left to find it. A task's model session cleanup that finds a
sandbox acquires the task's sandbox, which can replace the one it found, and fails unless its guest
confirms a purge of the harness's session state from the disk.
