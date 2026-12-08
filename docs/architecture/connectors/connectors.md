# Connectors

A connector is nixie's code for one outside service, such as Google, the mail host, a phone
provider, a coding system or an MCP server. Each connector holds tools, and for each tool that
changes something outside nixie it declares how nixie learns the outcome of an attempt that ended
with no result: by sending again under an idempotency key, by a read-only check with the provider,
or by asking the user. nixie never sends a possibly-sent action again blindly, as
[decision 0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md) says, so every
connector must say truthfully whether a request may have reached its provider. Google's connector
also holds connections, one per account the user grants, through an OAuth client the user
registered. No other connector has connections.

A queued tool is a tool whose calls run as actions on the action queue. A tool with no queued part,
such as a read, runs in the turn and declares nothing about outcomes. A task step can also run a
queued call itself, and an unknown outcome there always goes to the user, whatever the connector
declares. A connection is one account's grant, with its tokens, its scopes and its status. A scope
is one permission the provider granted.

[Actions](../core/actions.md) owns what the queue does with a key, a check and each result.
[Credentials](credentials.md) owns the tokens, the fetcher that adds them to a request, and the
status changes that refreshes cause. [Tool calls](tool-calls.md) owns the registry that lists the
tools. The connectors that run in a sandbox, such as code runs, the computer and web fetch, follow
[sandboxes](sandboxes.md) and [outbound requests](outbound-requests.md) as well.
[Feature switches](../platform/feature-switches.md) owns what happens to the actions of a connector
the deployment switched off. A Google action waits while Google is off, so it never fails as an
unknown tool.

## The result of an attempt

Return refused only when you can show that the provider did nothing or refused for good, because the
queue settles a refused action as failed and never looks at it again. A network failure after the
request left, a timeout, and an error from a provider that may have acted all count as ambiguous,
which sends the action down the path its connector declared for an unknown outcome. Two connectors
bend this rule:

- The MCP proxy counts a tool result that the server marks as an error as refused, because the
  server answered and said the call failed. It counts a broken connection and a result it can't read
  as ambiguous, because the server may have written before it failed.
- Drive refuses a change whose upload answer shows the file became shared, so that refusal can
  follow content that already reached other people.

A connector whose provider decides the recipients when the attempt runs reads them again as the
attempt begins, and compares them with the destinations the policy checked. When they differ, it
sends nothing and returns destinations changed, so a mail or an invitation never reaches someone the
policy never checked. Gmail's replies and drafts and Calendar's guest changes do this. Keep the
comparison true through the write: Gmail sends the exact draft whose recipients it compared, and
Calendar makes its change conditional on the event it read. A Gmail reply to someone else's message
outside Spam and Trash that goes to its sender also passes the sender as the reply target, which the
policy lets that reply reach with no rule.

## Settling an unknown outcome

Each queued tool declares one of 3 ways to settle an unknown outcome. Pick the one the provider
supports, and declare that the user decides only when it supports neither.

- **Send the attempt's idempotency key** with the request, so the provider ignores a duplicate.
  Declare how long the provider keeps a key, with a margin under its real limit, because the queue
  checks that window before it retries on its own after an unknown outcome. A retry the user asks
  for skips the window, and the MCP proxy assumes a fixed window because a server never states one.
- **Supply a check** that reads the provider and never writes to it, and returns found, not found or
  inconclusive. A check that tells this action's effect from another's needs a mark that every
  attempt of the action carries. Gmail and the mail host send a Message-ID made from the action's
  ID. A Calendar or Drive write stores a private marker property, made from the action's ID and the
  time the queue recorded it, in the same request as the change. A check of an end state, such as a
  cancelled event, an RSVP or a thread's labels, settles the action whenever that state holds,
  whoever caused it. [Texts](#texts) describes the phone's check. Declare a wait before a not-found
  answer counts when the provider shows a write late. Declare that a not-found answer goes to the
  user when a duplicate is worse than a question, as Gmail's sends and the phone's send do.
- **Ask the user** about every unknown outcome when no key covers the write and no read can confirm
  it. A coding session's steer, which types text into the running session, would type it again. A
  Gmail wake rule, which wakes the assistant when matching mail arrives, replaces itself when set
  again, so no read can say whether the first one stands.

Return inconclusive from a check that can't decide. The queue brings an inconclusive action to the
user, and a wrong not found sends the action again when the connector retries on not found and the
action has an attempt left. A check may write to nixie's own records: the Gmail sent check sets the
reply rule that a send it finds would have set, unless the rule has expired.

An existing Calendar event or Drive file keeps only its newest markers, and each write drops the
oldest beyond that count. A missing marker proves an edit never landed only while the item holds
fewer markers than the count, so a check of an edit that finds no marker on a full item is
inconclusive. A delayed attempt whose marker would be the one dropped writes no marker. A create
check finds its item another way: Drive searches for the marker, and Calendar reads the event by an
ID made from the action's ID.

## Connections and accounts

Each deployment registers its own OAuth client with the provider, as
[decision 0010](../../decisions/0010-oauth-clients.md) says, and nixie holds one live client per
connector. The client's origin is https, with no path, and is the same as the origin of the page
that registers it, because the provider sends the browser back to that origin. A test build also
accepts http on 127.0.0.1. Removing the client deletes its secret and revokes nothing, because the
provider keeps the client until the user deletes it in the provider's console. nixie refuses to
remove a client that an unlapsed consent names, or a connection whose forget has not finished.

A consent's state works once, only for the device session that started it, and only until the
consent lapses. The connection's account comes from the provider's ID token, never from what the
client sends.

nixie keeps one connection per account, keyed by the ID token's subject. A consent for an account
that a live connection reaches renews that connection's token in place, and keeps its label and
short ID. A consent that names a connection to renew keeps no token when it returns another account
or the connection is no longer live. A consent that names no connection, for an account whose forget
is still running, waits for the forget to end, and keeps no token when the wait passes its limit.
The decision runs under a lock in the connections module, so two consents for one account that
finish together make one connection.

After each consent, the connector's check reads each scope with the new token. A scope that the
provider's token response left out stays missing even when its read passes, because a read can pass
for a token that holds a narrower scope. A token response that names no scopes leaves the reads to
decide, and reads that fail leave the token response to decide. A daily check reads each live
connection's scopes again, and can clear a scope missing only because its API was off, never one
found not granted. A check that fails keeps what the last check found, and so does a check that
began before a consent renewed the connection.

The scope rule leaves a connector tool off the tool list when every live connection lacks one of its
scopes. A tool stays listed while one connection holds all its scopes, because each call reaches one
connection. With no live connection, the scope rule holds nothing back, and a call fails as
connection unavailable. A call's connection comes from the connection it names, the prefix of a
Google item ID it passes, or the task's pins. A call that still has 2 or more live connections after
those fails and lists the ones it may name.

The definition tool pins each connector tool of a task definition to connections, and refuses a
definition that names a connection none of its tools can use, so a definition saved through it never
reaches an account its creator could not. A definition file that leaves a tool out of its pins lets
that tool reach every live connection. The decision point denies a call outside the pins, as
[the decision point](../policy/decision-point.md) explains, and the connector opens no account
outside them.

## Connection status

Each live connection's status comes from the credential's state, the grant's end and the user's
switch. Calls stop in 2 statuses: needs consent, when the provider refused the grant for good or the
grant ended, and disconnected, when the user turned the connection off. Calls still run while a
connection is failing or near the end of its grant. A call reads the status when it resolves its
connection, and each request reads the switch again before it leaves, so a long call sends nothing
new after the user turns the connection off. Turning a connection off keeps the grant, the tokens
and the keys, so turning it on again needs no new consent while the grant still works. A connection
under a forget can't be turned on or off.

## Revocation

Forgetting a connection runs through the erasure runner, and [forgetting](../core/forgetting.md)
owns the order of its stages. The connection's forget aborts nixie's requests in flight, which can't
undo a request the provider already received, and records the outcome of its revocation before the
runner deletes the keys. The connection keeps its row and short ID, with no account, label or token
left readable. The forget also erases what other modules keep of the connection, such as Gmail's
wake rules and the text of mail those wakes put in sessions. The runner can run that step more than
once, so make it safe to repeat.

A connection gets one revocation request at most. The forget records the outcome as confirmed,
refused, unknown or not attempted, and never sends again once an outcome exists. A process that
crashed between sending and recording can't know whether the request left, so when the Google
connections start, they record unknown for every open forget with no outcome.

Google ends the whole grant of an account when any one token of it is revoked. nixie therefore never
revokes a token whose account it knows a live connection reaches: a consent that it discards for
such an account records not attempted before the runner forgets the token. A token whose account
nixie never learned, such as one from a failed exchange, is revoked with no such check. The
credential store also revokes a few tokens outside a forget, such as one from a token response with
no refresh token; [credentials](credentials.md) owns those.

MCP grants are not revoked. Forgetting an MCP server's grant deletes the token and the key that
sealed it, so nothing readable stays in the database, and
[forgetting and backups](../core/forgetting.md#forgetting-and-backups) says when older backups stop
opening it.

## Texts

The phone connector gives the assistant one number at a phone provider, Twilio, and runs only when
the config has a `phone` section. nixie polls the provider for texts that arrive, so it needs no
address the internet can reach. It stores each new text before it delivers the arrival, so a crash
between the two delivers the text again and never loses it. On its first start it takes no text the
provider already held. Every field of a received text reaches the assistant marked as untrusted.

Sending a text is the one queued phone tool, and the policy checks the number as its destination.
The adapter returns refused only for a client error other than a rate limit, because every other
answer may follow a text that went out. A send the provider accepted claims the provider's message
ID, and an attempt of an action that holds a claim sends nothing again. The check claims a sent text
only when exactly one unclaimed text to the same number with the same body remains, stamped at or
after the attempt began, and no other unsettled send has the same number and body. Every other match
is inconclusive, and a not-found answer goes to the user, because a duplicate text is worse than a
question.

## MCP servers

An external MCP server reaches the assistant only through nixie's proxy, as
[decision 0009](../../decisions/0009-mcp-proxy.md) says. nixie is the MCP client, the assistant
never connects to a server, and the text of every result reaches the assistant marked as untrusted.
Images go beside that text, unmarked. Each server signs in with OAuth and holds at most one grant,
with no connection or account, and a server with no grant waits for the user to sign in. The user
lists servers in the config file, and each server's ID prefixes its tools' names. The config load
refuses an ID from a fixed list of nixie's tool prefixes, and the conversation's start refuses one
that clashes with a tool it registers, so an outside tool never takes a built-in tool's name.

A server's settings that need the user's approval are its URL, its client ID, its scopes and the
private range it may reach. A new server, and a config change that widens those settings, holds the
server until the user approves a proposal that shows every one. A new URL or client ID counts as
widening. A change that only narrows applies at once, and drops the grant when a scope goes, because
a refresh would keep the scope. A declined proposal comes back only when the config asks for
different settings. A server removed from the config loses its credential after the removal commits,
so a crash between the two leaves the credential stored, and no later start deletes it.

Each tool runs under a declaration: the effects, destinations, amount and content that the policy
judges a call by. An override file in the user's definitions gives it when one exists. Otherwise the
tool's MCP annotations give it, with the standard's defaults for a missing hint, so a tool that
doesn't say it only reads counts as one that writes and sends, and deletes unless it says it
doesn't. A read-only or destructive hint that isn't a boolean leaves such a tool with no
declaration, and the proxy hides it, so a gap fails closed. An override that names an argument the
tool lacks, or a check tool the server doesn't list, stops the tool until the override fits again.

The proxy pins each tool to the exact form that the policy judged: its name, title, description,
annotations, and input and output schemas.

- A tool is pinned at the first listing that holds it, unless the proxy refuses its name.
- A new form that the proxy can show accepts no input the pinned one refused moves the pin and
  leaves a notice for the user.
- A new form that the proxy can't show is no wider stops the tool and proposes the change to the
  user.
- A listing that drops a tool keeps its pin, and a later listing that brings the pinned form back
  exposes it again, unless its override no longer fits.

A forget that erased the pinned form is the exception: the pin moves to the newest form, because
nothing is left to compare it with.

A queued call's arguments go to the server only when the tool's current pinned form accepts them. A
queued call that recorded a pin, and whose tool now has another pin or another declaration, sends
nothing on its first attempt and returns refused and retryable, so the queue retries it while it has
attempts left. A later attempt of such a call may already have sent, so it returns ambiguous. A pin
that moves while the proxy clears the call refuses the call for good. A recovery runs only under the
saved copy of the user's definitions that the first attempt ran under, so a key or a check that a
later override adds never settles an earlier attempt.

An override declares how a queued call settles. An idempotency key names an argument that the proxy
fills with the action's ID when the queued action runs, so that argument can't also be a
destination, an amount or content the call is judged by. A check names another tool of the same
server, and the proxy runs it with the call's own arguments, only when that tool declares nothing
but a read. The proxy counts an empty result as not found, which can send the call again, so name a
read whose empty result means the write never landed. An error or a result of only images is
inconclusive. A tool with no override settles nothing: the proxy never sends it a second time, and
an unknown outcome goes to the user.
