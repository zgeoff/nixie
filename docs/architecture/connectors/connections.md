# Connections

Only Google's connector holds connections, one per account the user grants, through an OAuth client
the user registered. A consent at the provider creates or renews a connection, the connection's
status decides whether calls reach it, and a forget of the connection sends the provider at most one
revocation request.

A connection is one account's grant, with its tokens, its scopes and its status. A scope is one
permission the provider granted.

[Credentials](credentials.md) owns the tokens and the status changes that refreshes cause.
[Tool calls](tool-calls.md) owns the registry that lists the tools.
[Forgetting](../core/forgetting.md) owns the erasure runner and the order of its stages.
[MCP servers](mcp.md) owns the grant an MCP server holds, which is no connection.

## OAuth clients

Each deployment registers its own OAuth client with the provider, as
[decision 0010](../../decisions/0010-oauth-clients.md) says, and nixie holds one live client per
connector. The client's origin is the https origin, with no path, of the page that registers it,
because the provider sends the browser back there. A test build also accepts http on 127.0.0.1.
Removing the client deletes its secret and revokes nothing, because the provider keeps the client
until the user deletes it in the provider's console. nixie refuses to remove a client that an
unlapsed consent names, or a connection that a forget has not yet cleared.

## Consent

A consent's state works once, only for the device session that started it, and only until the
consent lapses. The connection's account comes from the provider's ID token, never from what the
client sends.

nixie keeps one connection per account, keyed by the ID token's subject. A consent for an account
that a live connection reaches renews that connection's token in place, and keeps its label and
short ID. A consent keeps no token when it can't land where it was meant to: it named a connection
to renew and returned another account or found that connection no longer live, or it named none and
a forget of its account did not clear the old connection within the consent's wait. The decision
runs under one lock, so two consents for one account that finish together make one connection.

## Scopes

After each consent, the connector reads each scope with the new token. A scope that the provider's
token response left out stays missing even when its read passes, because a read can pass for a token
that holds a narrower scope. When the token response names no scopes the reads decide, and when the
reads fail the token response decides. A daily check reads each live connection's scopes again, and
can clear a scope only when the last check found it missing because its API was off. A check that
fails keeps what the last check found, and so does a check that began before a consent renewed the
connection.

The scope rule leaves a connector tool off the tool list when every live connection lacks one of its
scopes. A tool stays listed while one connection holds all its scopes, because each call reaches one
connection. With no live connection, the scope rule holds nothing back, and a call fails as
connection unavailable.

## Pins

A call's connection comes from the connection it names, the prefix of a Google item ID it passes, or
the task's pins. A call that still has 2 or more live connections after those fails and lists the
ones it may name.

The definition tool pins each connector tool of a task definition to connections, and refuses a
definition that names a connection none of its tools can use, so a definition saved through it never
reaches an account its creator could not. A definition file that leaves a tool out of its pins lets
that tool reach every live connection. The decision point denies a call outside the pins, as
[the decision point](../policy/decision-point.md) explains, and the connector opens no account
outside them.

## Connection status

Calls stop in 2 statuses: needs consent, when the provider refused the grant for good or the grant
ended, and disconnected, when the user turned the connection off. Calls still run while a connection
is failing or near the end of its grant. A call reads the status when it resolves its connection,
and each request reads the switch again as it begins, so a request that begins after the user turns
the connection off sends nothing. Turning a connection off keeps the grant, the tokens and the keys,
so turning it on again needs no new consent while the grant still works. A connection under a forget
can't be turned on or off.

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
connections start, they record unknown for every open forget of a connection with no outcome.

Google ends the whole grant of an account when any one token of it is revoked. nixie therefore never
revokes a token whose account it knows a live connection reaches: a consent that it discards for
such an account records not attempted before the runner forgets the token. A token whose account
nixie never learned, such as one from a failed exchange, gets a revocation request with no such
check.
