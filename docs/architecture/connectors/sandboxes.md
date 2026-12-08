# Sandboxes

nixie runs each of its own model harnesses in a sandbox, as well as each program that loads a web
page, runs the assistant's code, draws a picture or drives the assistant's desktop. The tools, the
credentials and the records stay on the server. A sandbox reaches nixie through the frames its guest
program writes on its standard output, and through the tool route, a connection that the sandbox
adapter opens for that sandbox alone. The design treats every sandbox as hostile. On imp, nixie
learns whose tool call it is from the connection the call arrives on, and ignores what the guest
claims. A guest holds a placeholder for each credential, and the broker adds the real value on the
way out. The imp adapter records each sandbox before the runtime makes it, so the restart sweep can
find a recorded sandbox that a crash leaves behind.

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

A sandbox's kind is the rule for what the sandbox may hold: its egress, whether it may hold a model
grant, and whether it has a tool route. The core kinds follow 3 patterns:

- A model loop, which is the conversation, a worker or the checker, has no egress, holds only the
  model grant, and has a tool route, except the checker, which calls no tool.
- The fetch and computer sandboxes have public egress, no grant and no tool route.
- A code run has no egress, no grant and no tool route.

Build every spec through the spec builder in `modules/sandbox/`, because the builder is the only
part that sets the tool route from the kind and keeps a model grant it is given only when the kind
allows one. The adapter's spec check never refuses a grant on a kind with no egress, nor a tool
route on a kind without one, so a hand-built spec can carry both.

A sandbox with public egress never holds a grant, because a grant is an exit for whatever the
sandbox holds: a guest that reaches any address could send the credential's use anywhere. A sandbox
with allowed egress can hold a grant only when a feature marks its kind so, and the coding feature
marks the one such kind.

nixie parses stored specs long after it wrote them, such as when the sweep reads each live sandbox's
grants, so a stored spec must still parse while its feature is off and after a downgrade. A kind
that a feature adds therefore stays listed while the feature is off, and the kinds that the computer
replaced still parse. For the same reason, a new use of a sandbox borrows an existing kind whose
rule fits: the render sandbox takes the code run's kind, because a kind of its own would leave the
previous release unable to read the stored spec.

## The sandbox record

The [event log](../core/event-log.md) folds the adapter's create, sleep, wake and destroy records
into one row per live sandbox. The row holds the sandbox's spec and what the sandbox belongs to, and
a later read or list finds the sandbox only through its row.

The imp adapter writes the created record before it asks the runtime for the sandbox, so no imp
exists without a row, and the restart sweep can find one that a crash left half made. When the
runtime then fails the create, the adapter removes what it made and records the sandbox as destroyed
with a failed create. When that removal fails too, the row stays, so a later sweep can retry it.

A row never proves that the sandbox exists: a host can lose an imp with no destroy from nixie, and a
restore can replace the test sandbox's folders. Each read and each list checks every row it finds
against the runtime, records a missing sandbox as destroyed, and leaves it out.

A read can also hand back a sandbox marked as retired, one that still runs but that its caller must
replace. imp marks a sandbox retired when impd backs up the imp, so its disk would outlive it in
impd's backups, or when one of its grants no longer works, such as after a credential rebind revoked
it or when the gateway counts requests and the grant lacks the gateway's path filter.

A caller that keeps a sandbox across steps or restarts, such as the conversation, the checker or the
computer, reuses a listed sandbox only when it is not retired and its spec equals the one the caller
would build now. A task that still holds its sandbox's ID checks only that the sandbox holds the
task's current model grant. nixie refuses to create any sandbox on an impd that cannot leave an imp
out of its backups. A sandbox's disk can hold the user's text, such as the conversation's
transcript, which a forget or a reset must be able to destroy.

Sandbox IDs are random and short, because each ID is also the imp's name, and it must fit imp's
limit on names.

## The tool route

```mermaid
flowchart LR
  guest[guest program] -->|request with bearer token, to a loopback port in the imp| forward[reverse forward of the imp]
  forward -->|Unix socket| endpoint[tool endpoint of the task]
  endpoint --> call[tool call]
```

The imp adapter opens a reverse forward for each sandbox with a tool route: a port inside the imp
that impd carries out to the host and binds to that one imp, so every connection through it comes
from that sandbox. The adapter connects each such connection to the Unix socket of the conversation,
task or worker run that the sandbox belongs to, and the guest has no say in which. The imp has no
network route to the host, because a firewall rule that let it reach the tool endpoint would open
the whole host address, impd included.
[Decision 0020](../../decisions/0020-the-tool-route-is-a-channel-per-sandbox.md) holds the reasons.
An adapter for another runtime must give each sandbox that calls tools a connection bound to that
sandbox, or run no kind that has a tool route.

The tool endpoint opens one socket for the conversation, one for each started task when its runner
first takes its sandbox, and one for each worker run. A worker run's sandbox reaches the worker
run's own socket, so its calls get only the tools that the worker run was given. nixie creates the
sockets' folder so that only nixie's user can open it. Each socket's name is a hash of the writer
epoch and the ID, so an older nixie process that stops never removes the socket of a newer one.

Each endpoint accepts its own run token and a token for each step it started, and refuses any other:

- The conversation and task guests use a step token for each turn. A call under it carries the
  step's identity, so a write that the step's lease guards can refuse a call from a step that lost
  its task. The token stops working when the step ends.
- A worker guest gets the run token of the worker run's endpoint, because a worker run is one turn.
- Every token of an endpoint stops working when its endpoint stops, and the socket goes with it, so
  an endpoint started again for the same task refuses an old token.

On imp, the route confines a guest to its own socket, and that endpoint refuses a token it did not
issue, so a token learned from another task opens nothing.

The forward closes when the imp sleeps, and opens again when it wakes or before any command runs in
it. impd can start an idle sleep between the forward's open and a command's start, so the adapter
opens the forward once more after the command starts.

The test sandbox relays the route through a port on the host's loopback, which any local process can
reach. The rule that a connection is bound to one sandbox holds only on imp.

## Grants

A grant pairs a broker secret with the one host it covers, and the guest's environment holds a fixed
placeholder in the credential's variable. The broker replaces the placeholder on requests to that
host, so no broker-managed credential value is ever in a spec, a frame, a guest's environment or a
record. A grant's record holds its broker secret's name and its host, and at most adds the
credential's reference and keyed fingerprint.

Before it creates an imp, the adapter checks each grant against impd. impd must hold the secret, and
the secret must cover the grant's host and no other. Without the gateway, a grant that lists paths
reaches only those paths on its host. The model harnesses list the model API's paths on each model
grant they build, but a stored grant may lack them, and the adapter installs such a grant with no
path filter. When the model gateway counts requests, every grant must name a gateway route, and its
secret must send to the gateway. The adapter then limits the grant to the path of its own sandbox
and route, so the gateway knows which sandbox sent each request.

The adapter writes a record that it started to install a secret before it installs it in the broker,
so a crash between the two leaves a name that the cleanup can find. When the broker holds a secret
under the name before the grant, such as a key the sandbox host keeps, the adapter writes no such
record and installs nothing, and the sandbox's grant record still follows.

After each destroy, and in the restart sweep, nixie tries to remove each broker secret that its
records show it installed: a name with a started record, or a name in a grant record that carries a
credential reference. The cleanup keeps a name that a live sandbox's row grants, a name that the
config's host-held profiles give, and a name this process added, because a runner caches a grant and
may use it again after its last sandbox goes. A removal that fails is logged and left for the next
cleanup.

A failed create takes its grants' names out of this process's added names, so the cleanup removes
them, and the caller grants again on its next try. Adds and removals run one at a time, but a create
runs outside that queue, so a name is safe from the cleanup only while this process holds it as
added or a sandbox row grants it.

## The wire

A guest program speaks to the server in frames on its standard input and output. Each frame is a
4-byte length followed by one JSON message, and the wire library in `libs/wire/` holds the schema of
every message for the turn guests, the fetcher, the render program and the computer. A guest package
depends only on libraries, so the wire is the one place that both sides share.

The server treats every guest frame as untrusted input, and each reader validates the messages it
consumes. The frame decoder reads each frame's claimed size and refuses a size past the cap before
it allocates the frame's buffer, so a guest cannot make the server allocate one huge frame. A frame
past the cap stops the guest. Raise a cap only with a reason that holds for the largest message a
hostile guest could claim to send.

The server encodes every frame of the harness turn protocol through one encoder, which checks the
frame against the harness's capabilities. It throws before it writes any bytes when the harness
lacks a frame or a field, such as a live message or a resume point. Send each new kind of turn frame
through that encoder, and give it a capability when not every harness supports it.

A code run's program and the adapter's own file commands run as plain commands, with their output
capped, and speak no frames.

On imp, a stopped guest gets a SIGTERM, and impd kills its processes after a grace period. When a
command outlasts the kill too, the adapter closes its connection, so a command that nixie asked to
stop never holds the server's caller. A command that nixie never asked to stop holds its caller
until it ends.

## Sleep, destroy and the restart sweep

A sandbox that sleeps keeps its memory and its disk. On imp, its tool route closes too, and the test
sandbox only pauses its processes. A task's sandbox that can suspend its memory sleeps between
steps, and the next step wakes it.

A destroy closes the route, removes the imp and records the destroy, which deletes the row. The
secret cleanup then runs. When the gateway counts requests, a sandbox keeps its count until its
destroy succeeds, because a sandbox whose destroy failed may still run. nixie then tries once to
remove the count, and only logs a failure, because no row is left to retry it from.

Every sandbox belongs to one owner, such as the conversation, a task, a worker run, a code run, or a
fixed role like the checker, the computer, the fetcher or the render program. Each cleanup destroys
the sandboxes of the owner it cleans:

- A task that ends destroys every sandbox that belongs to it. When one fails to go, the task's
  cleanup fails, and the next sweep tries again.
- The fetch and render sandboxes are made new for each use and destroyed after it. After a create or
  a destroy fails, each destroys the leftovers of its owner before its next create, so a failure on
  the last use leaves a sandbox for the restart sweep.
- A forget destroys the sandbox of each code run whose text it erases before it deletes the text's
  key. A code run whose sandbox was still being created destroys it on arrival and runs nothing in
  it.

Two callers must therefore never share an owner. A worker run's sandbox belongs to the worker run's
own ID, never to the task that called it, because the task's cleanup would destroy it mid-call. A
second fetch service in one process needs an owner of its own.

The restart sweep destroys each recorded sandbox whose owner it does not keep. It keeps the
conversation, the checker, the computer and the desktop owners that the computer replaced, each
fixed task of a runner that keeps sandboxes, and each open started task whose runner keeps
sandboxes. A worker run, a code run, a fetch or a render that a restart cut short therefore loses
its sandbox. When you add a sandbox that must outlive a restart, add its owner to the kept list.

When the release names its images, the sweep also destroys a kept sandbox on an image the release no
longer holds, except the sandboxes of the conversation and of the computer, its replaced desktop
owners included. The computer copies the desktop's folders into a sandbox on the new image and keeps
the old ones until a copy succeeds. The conversation tries to copy its session files into the
sandbox it keeps, and destroys the old one even when every copy fails. A destroy that fails is
logged and its row stays, so the next sweep retries it while the sandbox still qualifies for
removal.

A server reset tries to destroy every recorded sandbox of the active adapter, and refuses to wipe
the log when any destroy fails. The reset wipes the sandbox records, and a sandbox that stayed would
keep the conversation's transcript with nothing left to find it. A model session cleanup that finds
a sandbox sends the guest a purge frame, which removes the harness's session state from the
sandbox's disk and keeps the sandbox, and the cleanup fails unless the guest confirms the purge.
