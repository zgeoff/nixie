# Connections

Only Google's connector holds connections, one per account the user grants, through an OAuth client
the user registered. A consent at the provider creates or renews a connection. The connection's
status decides whether a call can reach it. A forget ends the connection through the erasure runner,
which sends at most one revocation request for it, as [revocation](#revocation) explains.

A connection is one account's grant, with its tokens, its scopes and its status. A live connection
is one that a finished consent made and that no forget has begun on, whether the user has it
switched on or off. A pin is a task's list, for one connector tool, of the connections that tool may
reach.

[Credentials](credentials.md) owns the tokens and the status changes that refreshes cause.
[Tool calls](tool-calls.md) owns the registry that lists the tools.
[Forgetting](../core/forgetting.md) owns the erasure runner and the order of its stages.
[MCP servers](mcp.md) owns the grant an MCP server holds, which is no connection.

## OAuth clients

The user registers their deployment's own OAuth client with Google, as
[decision 0010](../../decisions/0010-oauth-clients.md) says. nixie accepts at most one live client
per connector, and refuses to start a consent without one. The client's origin is the https origin
of the page that registers it, and must match that request's `Origin` header. The provider sends the
browser back to a fixed callback path under that origin. A test build also accepts http on
127.0.0.1. Removing the client deletes its secret and revokes nothing, because the provider keeps
the client until the user deletes it in the provider's console. nixie refuses to remove a client
while an unlapsed consent or a connection that no forget has cleared names it, a switched-off
connection included.

## Consent

A consent's state is the random value that ties the provider's callback to the device session that
started the consent. It works once, only for that device session, and only until the consent lapses.
A retry of an unused consent gets a new state, which ends the earlier callback URL before the
consent lapses. The connection's account comes from the provider's ID token, never from what the
client sends.

nixie keeps one connection per account, and matches a consent to a connection by the ID token's
subject, Google's ID for the account, read from each connection whose keys remain. A consent for an
account that a live connection reaches renews that connection's token in place, and keeps its label
and short ID. A consent keeps no token when it can't land where it was meant to: it named a
connection to renew and returned another account or found that connection no longer live, or it
named none and matched a connection under a forget that did not clear within the consent's wait.
nixie discards that token through a forget, which can outlast the consent. A consent matches the old
connection only while its keys remain, so a consent that finishes after the keys are gone makes a
new connection. A consent already waiting waits until the forget clears the connection, even when
the keys go first.

The match and the write run under one lock, so two consents for one account that finish together
make one connection. The wait runs outside the lock. When the forget clears within the wait, nixie
matches the consent again, because the answer can change during the wait.

## Scopes

Once the ID token names the account, a consent marks a scope granted only when a read with the new
token passes and the provider's token response named the scope, because a read can pass for a token
that holds a narrower scope. A read that gives no answer for any one scope leaves every scope to the
token response. A token response with no scope field leaves the scopes to the reads, but an empty
scope field names none, so every scope stays missing. When neither answers, the connection records
no scope as granted or missing.

A daily check reads each live connection's scopes again. It marks a scope granted only when the
stored scopes already hold it as granted, or as missing because its API was off. A connection with
no stored scopes takes the check's result as it is. A check that fails leaves the stored scopes
alone, and a check that began before a consent renewed the connection can't overwrite the scopes
that consent wrote.

The scope rule leaves a connector tool off the tool list when every live connection, switched-off
ones included, has one of the tool's scopes recorded as missing. Each call reaches one connection,
so one connection with none of the tool's scopes missing keeps it past the scope rule, and the
tool's [pins](#pins) can still take it off. With no live connection, the scope rule holds nothing
back, and a call fails as connection unavailable.

## Pins

A call's connection comes from the connection it names or the prefix of the Google item IDs it
passes, and a call whose arguments point at 2 connections fails. A call that points at none uses the
one live connection its pins allow. When the pins allow 2 or more, the call fails and lists them,
switched-off ones and ones that need consent included. Gmail's wake cancel tool is the exception: it
takes the connection from the rule it cancels, and looks for that rule in every live connection its
pins allow.

A tool that the pins leave out reaches every live connection. A tool whose pins name no live
connection, an empty list included, reaches none, and leaves the tool list of any run whose tool
server reads the connections. The definition tool pins each connector tool that a task definition
lists to the connections that hold its scopes, narrowed to the connections the definition names. It
refuses a named connection that no listed connector tool can use, or, when the definition lists
none, that no connector tool can use. The decision point denies a definition whose pins give a tool
a connection that the creating task's own pins don't, and denies a call outside the pins, as
[the decision point](../policy/decision-point.md) explains. The connector opens no account outside
the pins.

## Connection status

Calls stop in 2 statuses: needs consent, when the provider refused the grant for good, the grant
ended, or a crash lost a refresh, and disconnected, when the user turned the connection off. A call
reads the status as it resolves its connection, and a connection under a forget is no longer live,
so a call never reaches it to read its status. Calls still run while a connection is failing or near
the end of its grant. Gmail's wake cancel tool ignores both statuses, because it ends only a rule
that nixie keeps. Each connector fetch reads the switch again as it begins, so a fetch that begins
after the user turns the connection off sends nothing. A fetch already past that read can still
refresh its token and retry. Turning a connection off keeps the grant, the tokens and the keys, so
turning it on again needs no new consent while the grant still works. A connection under a forget
can't be turned on or off.

## Revocation

A connection's forget aborts nixie's API requests in flight on it, which can't undo a request the
provider already received. A token refresh runs to its own deadline instead. The forget records the
outcome of its revocation before the runner deletes the keys, so the revocation can still read the
token. Once the keys are gone, the connection keeps its row and short ID, with no account, label or
token left readable. The forget also ends the connection's Gmail wake rules, drops the matches they
held, and erases the text of mail its wakes put in sessions, and keeps the wake records. Make that
step safe to repeat, because the runner can run it more than once.

The runner sends at most one revocation request for a connection, records its outcome as confirmed,
refused, unknown or not attempted, and never sends again once an outcome exists. A refresh in flight
when the forget began can revoke the token it gets back, in a request of its own. A process that
crashed after a forget began can't know whether the request left, so when the Google connections
start, they record unknown for every open forget of a connection with no outcome, and so does a
second attempt in the same process. While Google is off, an open forget of a connection stays open
until Google starts again.

Google ends an account's whole grant to the OAuth client's project when any one token of it is
revoked. So nixie sends no revocation for a token it drops from a consent whose account a live
connection reaches. When nixie discards such a token through a forget, it records not attempted
before the runner forgets the token. An exchange that returns no refresh token keeps nothing, so no
forget and no outcome follow it. A token whose account nixie never learned gets a revocation attempt
with no such check. The runner records not attempted for it when the client or the token is gone.
