# Outbound requests

nixie sends requests to the internet for the assistant's tools, for the services a deployment
configures, and for the user's devices. A URL that the assistant, a web page, a browser or an
outside server can choose reaches only a public address, except the host of an MCP server that the
user paired, which may answer inside its private range. nixie resolves the host itself, checks every
address it gets, and connects to the one address it checked. Because the connection never resolves
the host again, a name that answers with a public address for the check and a private one for the
connection can't reach the user's network. Each redirect that nixie follows is a new hop that goes
through the same resolve, check and connect. Requests to URLs that the deployment's config or
nixie's own code names skip the check, and
[Requests that skip the check](#requests-that-skip-the-check) lists them.

```mermaid
flowchart LR
    URL --> Resolve[resolve the host] --> Check[check every address]
    Check -- none, or one is not public --> Refuse[refuse the hop]
    Check -- all public --> Pick[pick an IPv4 address]
    Pick -- only IPv6 --> Refuse
    Pick --> Connect[open a pinned connection]
    Connect -- redirect --> URL
```

A hop is one request in a chain of redirects, from the URL the caller named to the page that
answers. A pinned connection goes to the address the check passed and never resolves the host again:
the credential fetcher and the fetch sandbox's fetcher connect through a lookup that answers with
that address alone, and the checking proxy dials the address itself.

[Credentials](credentials.md) owns how a credential goes into a request and how a response is
scrubbed of it. [Sandboxes](sandboxes.md) owns the sandboxes that the fetch and computer guests run
in, and the egress that the sandbox host enforces. [The decision point](../policy/decision-point.md)
owns the rules that decide whether a tool call may reach a host.

## The address check

The check classifies an address by its range: an address passes when it falls in none of the
built-in special-purpose ranges and none of the deployment's denied ranges. The built-in IPv4 list
is RFC 6890's special-purpose ranges, with multicast, reserved and broadcast. An IPv6 address passes
only inside global unicast (`2000::/3`), outside its special-purpose ranges, such as documentation
and benchmarking. An IPv6 address that carries an IPv4 address, such as a mapped, 6to4, NAT64 or
Teredo address, is judged by the IPv4 addresses it carries in place of the global unicast range, and
passes only when each one passes, so `::ffff:127.0.0.1` is refused as loopback.

The deployment adds its own denied ranges in the imp section of its config: `host_addresses`, the
addresses of the machine nixie runs on, and `egress_deny`. The server reads them only when the
deployment selects the imp sandbox adapter. The web fetch with its skill and device fetchers, the
computer and the credential fetcher then pass both lists to the check. The push proxy passes
neither.

The check refuses a host when any one of its addresses fails, even when the others are public. The
connection uses one address, and refusing the whole host means a name that mixes a private address
in can't pass, whichever address it lists first. A name that resolves to no address is refused, and
so is one that does not resolve.

When every address passes, the check still refuses a host that has only IPv6 addresses, with the
reason "nixie reaches IPv4 hosts only". A host with both families connects to its first IPv4
address, whatever order the resolver gave. When the system lookup reports that a host doesn't exist,
the resolver asks for its IPv6 records itself, because a machine with no IPv6 route can't see them,
so the refusal can say that the host has only IPv6. Among the checked requests, only the
deployment's own service, below, may connect to an IPv6-only host.

## Pinning the checked address

For an https URL, TLS still checks the certificate against the host the URL names, and sends that
name for SNI when it is a DNS name, so pinning changes where the connection goes, and never which
certificate the connection accepts. Keep the resolve, the check and the connect in one hop: a
fetcher that checks a host and then hands the URL to a client that resolves it again lets the second
answer differ.

A fetcher reads no proxy from the environment, because a proxy would resolve the host itself. The
web fetch's transports set an empty proxy environment, and the push fetch tells Bun to ignore
`NO_PROXY`, so the push request always goes through the checking proxy.

## Where the check runs

The check runs in these places, and each sends a request only after its own check passes:

- The credential fetcher, and the checked WebSocket opener beside it, in the server process. Most
  requests that carry a credential to an outside service go through one of them, as do an MCP
  server's sign-in discovery and its token requests.
  [Requests that skip the check](#requests-that-skip-the-check) lists the rest.
- The fetcher, in a fetch sandbox. It serves the web fetch tool, a skill's files from the web, and
  the declared fetches of the user's devices.
- The checking proxy, a small HTTP proxy. The computer guest runs one for its browser and one on a
  Unix socket for its terminal, and the server runs one for web push.

The checking proxy refuses a hop it can't check before the hop sends. For a plain http request, it
reads the whole body, scans the URL, the headers and the body for secrets through the server, and
refuses a chunked body or one past its size limit, because it can't scan either before it sends. It
forwards only the first plain request of a connection, so a second request can't leave unscanned.

The checking proxy can't read inside a CONNECT tunnel, which can carry many requests, so it scans
only the tunnel's host and port. The computer's terminal may not tunnel at all. The browser may
tunnel, because the browser guest scans each request that the browser routes to it before the
request enters the tunnel. A redirect that the browser follows skips the guest's scan, and still
reaches only a host the proxy checked. The push proxy scans nothing and may tunnel, so it checks
only the address of the push service that the browser named.

## The credential fetcher

The credential fetcher reaches only the origins the caller passed, over https, and refuses a hop to
any other origin. It refuses a URL, or a redirect it follows, that holds a user name or a password.
It refuses a request that sets the credential's header or an identity header of its own, such as
`Authorization` or `Cookie`, even when no credential is bound. It drops the credential on the first
hop that changes origin. A caller that passes `redirects: 'none'` gets the redirect back as the
answer, before any check of its target. The OAuth token and revoke requests do this, and so does
every MCP request.

When the credential's binding names an OAuth provider, the fetcher also refuses that provider's
token, revoke and authorize hosts, and the `/oauth2` path and every path under it on any host, so a
tool that holds the credential can't reach the provider's token endpoints with it. A provider that
names a protected resource, as an MCP server's does, guards that resource on its own hosts, so the
fetcher then refuses only the `/oauth2/` paths.

Two fetch options loosen the address check, and the origin list and the pinned connection still hold
under both:

- `deploymentService` turns the address check off, allows http, and allows an IPv6-only host. The
  server passes it for the spend gateway alone, a service that the deployment runs beside nixie.
- `pairing` names one host and a private range. A hop to that host passes only when every address it
  resolves to falls inside the range, and every other host still needs a public address. An MCP
  server's config entry sets a pairing for a server on the user's own network. A config entry whose
  range holds a loopback, link-local or unspecified address is refused, because the proxy's request
  would then reach the machine nixie runs on. A change to the entry that widens the range, or adds
  one, needs the user's approval, as [connectors](connectors.md) describes.

When a test needs a loopback site, give it a test build. A test build can replace the resolver, the
address check, the certificate authority and the transport, and production code drops these through
the `NIXIE_TEST_BUILD` constant. A transport that a test build supplies runs after every check. A
test build also lets a pairing name a loopback range, and reach its loopback host over http, for the
stand-in MCP server.

## Requests that skip the check

These requests go out through the runtime's own fetch or socket, with no address check, because the
deployment's config or nixie's code names each first URL. The runtime's fetch follows their
redirects with no check either.

- The GitHub API, for the definitions repo and its installation token.
- The exchange rates service, for the spend display and the wallet's conversions.
- The capture gateway of each turn-input source.
- The imp server, over its WebSocket.
- The model provider's API, from the conversation guest's request rewriter and from the model
  gateway's upstream leg, which [the model gateway](../policy/model-gateway.md) describes.
- The encoder's model files, which the download checks against the SHA-256 that the repo pins.

Route a new request through the credential fetcher, its WebSocket opener, a fetch sandbox or a
checking proxy when anyone other than the deployment's operator can choose its URL, or any part of
its host. A URL from a config file the user edits counts as the operator's. A URL that a web page, a
tool's input or an outside server's answer supplies doesn't.

## The web fetch tool

The web fetch tool (`web.fetch`) fetches one page and returns its text or an image, or only the
status and content type of a binary response. The assistant names the page by a URL, by a
[link ID](#link-ids), or by the page ID of a copy the session stored.

For a call by URL or by link ID, the decision point decides the call on the host of the URL that the
assistant named, before any rewrite. A link ID resolves to its URL first, so the rules see the real
host and never the ID. A call by page ID reads the stored copy, sends no request, and names no host
to the rules. The rules decide only the first host. A redirect hop passes two checks in the server,
and no rule:

- The secret scan refuses a URL or a hop that holds a secret, so a page that tells the assistant to
  fetch a URL with a token in it can't send the token anywhere. The scan passes a URL that the
  assistant named when the user typed it, never pasted it, in one of the thread's newest messages.
  The `secret_typed_url_covers` setting decides whether that pass covers the URL's redirects too.
- The blocked-place check refuses a URL or a hop on a site that the user blocked, and, for a call
  that answers from the cache, the stored copy's final URL.

The fetcher in the sandbox asks the server before each redirect, and waits for an answer before it
sends the hop. The server tracks the previous URL itself, because a guest that a page took over
could lie about it.

Before it fetches, the tool rewrites a URL of a page shape it knows on GitHub, npm, PyPI or
Wikipedia to that site's raw or JSON form. Both checks above run on the rewritten URL. When the
rewritten URL answers 404, rate-limits, or has its host paused, the tool tries the URL the assistant
named, which passes its own checks and pause.

A session's fetched pages stay in the database, cut into parts, up to a byte limit per session, and
the oldest page goes first. The page just stored always stays, even past the limit on its own, so
its call can return it. A call for a URL that the session fetched within the cache window answers
from the stored copy, unless the call asks for a fresh copy or the cache is off.

A host that answers with a rate limit is paused for its `Retry-After` time, or a set backoff, up to
a cap, and a redirect pauses both the host the tool sent to and the host that answered. A web fetch
call waits out a short pause or ends on a long one. The pauses live in the server process's memory,
shared across sessions, so a restart drops them. A session cleanup and a conversation reset clear
every pause, because the pause list is not split by session, and it would otherwise keep the hosts
that a forgotten session fetched.

The declared fetches of the user's devices share the pauses and the secret scan. A declared fetch
follows a redirect only on its own host and on https, and it asks the rules again when the call that
showed the page did not decide its hosts. The skill reader fetches a skill's files with no secret
scan.

## The fetch sandbox

Each fetch runs in a new sandbox, which nixie destroys when the fetch ends, as
[decision 0021](../../decisions/0021-a-fresh-sandbox-per-fetch.md) records. A page that takes over
the fetcher then sees only its own fetch. The web fetch, the skill reader and the devices each have
a fetcher of their own, so their fetches can overlap. Each fetcher runs its fetches one at a time: a
fetch can return before its sandbox is destroyed, and the next fetch of that fetcher waits for the
destroy to end or time out. Each fetcher also has a sandbox owner of its own, because a fetcher
removes every sandbox its owner left when it starts and after a failed create or destroy, and a
shared owner would end another fetcher's fetch.

The fetch sandbox has public egress and no grants. The sandbox host enforces that egress outside the
guest, so a fetcher that a page took over and that skips its own check still can't reach a private
address. The imp adapter refuses public egress unless the deployment sets `host_addresses` and imp
enforces egress. The fetcher's own check stays, because its refusal names the reason for the
assistant.

## The search tool

The search tool (`web.search`) sends the assistant's query to the search provider that the
deployment configures, through the credential fetcher, and returns hits with a [link ID](#link-ids)
each. The query goes to the provider unscanned. The provider is the one destination, and the rules
see no host for a search. Each search counts against a daily cap of calls, and its configured price
counts against the spending budgets that [spending](../policy/spending.md) describes. The price
stays off the result the assistant reads, because it could steer what the assistant searches for. A
search that a forget ended while it ran returns no hits and stores no link, and nixie still charges
it, because the provider answered.

## Link IDs

A link ID, such as `L12`, names a URL that a page or a search hit showed in one session. The fetch
tool shows each link in a page's text as its ID, with the host and the start of the path for a link
to another site when they fit in the part. The assistant passes the ID back to open the page. Link
IDs break the rule that every record the model sees takes a short ID, which
[the database](../core/database.md) owns.

Each session numbers its own links from 1, and one URL keeps one number for the whole session,
across pages and searches. A session's links carry the session key, which is the conversation
session's key, or the task run's ID for a call outside a conversation session. Each ID counts
against the byte limit of the part that shows it, and a page can show hundreds of links, so a short
number keeps more of the page's text in each part.

The next number is the session's highest number plus 1, read and written in one write transaction,
so two pages stored at once can't take the same number. An ID carries no session, and the tool looks
its number up in the current session alone. An ID copied from another session, or from one that
ended, opens whatever link that number names in the current session, or fails, when the current
session has no such number, with an error that tells the assistant to fetch the page again by its
URL.

A forget ends a conversation session in two commits. It writes the invalidation record, and then
removes the thread's links and pages. A fetch or a search that was running in that session checks
for a newer invalidation inside the transaction that would store its links and pages, and stores
nothing when it finds one. Without that check, a fetch that ends after the forget would write the
forgotten session's links back. A call keyed by a task run belongs to no conversation session, so no
forget invalidates it and it skips the check. Keep that check in any new write of
conversation-session data to the link or page tables.
