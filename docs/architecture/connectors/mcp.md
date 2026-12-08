# MCP servers

An external MCP server reaches the assistant only through nixie's proxy, as
[decision 0009](../../decisions/0009-mcp-proxy.md) says, and the text of every result reaches the
assistant marked as untrusted. Images go beside that text, unmarked. The user lists servers in the
config file, and each server's ID prefixes its tools' names. The config load refuses an ID from a
fixed list of nixie's tool prefixes, and the conversation's start refuses one that clashes with a
tool it registers, so an outside tool never takes a built-in tool's name. The policy judges each
tool's calls by its declaration, and the proxy pins each tool to the form the policy judged.

[Actions](../core/actions.md) owns the queue that runs a queued call, what a result from the proxy
means, and the time the proxy assumes a server keeps an idempotency key.
[The decision point](../policy/decision-point.md) judges each call.
[Approvals](../policy/approvals.md) owns proposals. [Outbound requests](outbound-requests.md) owns
the private range a server may reach. [Forgetting](../core/forgetting.md) owns the erasure runner.
[Connections](connections.md) owns the connections that Google's connector holds.

## Grants

Each server signs in with OAuth and holds at most one grant, with no connection or account, and a
server with no grant waits for the user to sign in.

MCP grants are not revoked. Forgetting an MCP server's grant deletes the token and the key that
sealed it, so nothing readable stays in the database, and
[forgetting and backups](../core/forgetting.md#forgetting-and-backups) says when older backups stop
opening it.

## Server settings

A new server, and a config change that widens its URL, client ID, scopes or the private range it may
reach, holds the server until the user approves a proposal that shows every one of those settings. A
new URL or client ID counts as widening. A change that only narrows applies at once, and drops the
grant when a scope goes, because a refresh would keep the scope. A declined proposal comes back only
when the config asks for different settings. A server removed from the config loses its access when
the removal commits, and nixie deletes its stored credential after that, so a crash between the two
leaves the credential stored, and no later start deletes it.

## Declarations

Each tool runs under a declaration: the effects, destinations, amount and content that the policy
judges a call by. An override file in the user's definitions gives it when one exists. Otherwise the
tool's MCP annotations give it, with the standard's defaults for a missing hint, so a tool that
doesn't say it only reads counts as one that writes and sends, and deletes unless it says it
doesn't. A read-only or destructive hint that isn't a boolean leaves such a tool with no
declaration, and the proxy hides it, so a gap fails closed. An override that names an argument the
tool lacks, or a check tool the server doesn't list, stops the tool until the override fits again.

## Pins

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

## Queued calls

A queued call's arguments go to the server only when the tool's current pinned form accepts them. A
queued call that recorded a pin, and whose tool now has another pin or another declaration, sends
nothing on its first attempt and returns refused and retryable, so the queue retries it while
attempts are left. A later attempt of such a call returns ambiguous, because an earlier one may have
sent. A pin that moves while the proxy clears the call refuses the call for good. A recovery runs
only under the saved copy of the user's definitions that the first attempt ran under, so a key or a
check that a later override adds never settles an earlier attempt.

An override declares how a queued call settles. An idempotency key names an argument that the proxy
fills with the action's ID when the queued action runs, so that argument can't also be a
destination, an amount or content the call is judged by. A check names another tool of the same
server, and the proxy runs it with the call's own arguments, only when that tool declares nothing
but a read. The proxy counts an empty result as not found, which can send the call again, so name a
read whose empty result means the write never landed. An error or a result of only images is
inconclusive. A tool with no override settles nothing: the proxy never sends it a second time, and
an unknown outcome goes to the user.
