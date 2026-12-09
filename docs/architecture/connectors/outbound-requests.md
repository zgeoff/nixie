# Outbound requests

nixie uses checked connections for destinations named by web tools, the computer and push
subscriptions. The connection uses the address that passed the check, so a later DNS answer cannot
change where it goes. The assistant fetches pages in a disposable sandbox and searches through a
provider on the host. Both tools return outside content and let the assistant open a link by its ID
in the same session.

```mermaid
flowchart LR
    Fetch["Web fetch"] --> Gate["Server URL checks"] --> Guest["Fetch sandbox"]
    Guest -->|redirect URL| Gate
    Search["Web search"] --> Host["Host credential transport"]
    Client["Computer or push sender"] --> Proxy["Checking proxy"]
    Guest --> Check["Address check and pin"]
    Host --> Check
    Proxy --> Check
    Check --> Peer["Remote peer"]
```

The fetcher pins the connection to the checked IP address and keeps the URL hostname for HTTP and
TLS. A link ID such as `L12` names a URL that a tool showed in the session.

The [decision point](../policy/decision-point.md) explains which tool calls can proceed. See
[credentials](./credentials.md) for who holds and sends keys, and [sandboxes](./sandboxes.md) for
the isolation that holds even when a guest program misbehaves.

## Address checks

The shared checks in `libs/egress` refuse an empty answer or a host with any address that fails the
caller's check, even when another answer could connect. Public paths reject built-in special-use and
private ranges and any deployment ranges the caller supplies. The check applies the IPv4 rules to
addresses carried inside recognized IPv6 forms, so an IPv6 spelling cannot make a private IPv4
address public.

The resolver tries the IPv6 records when the system lookup fails with a missing-address error, so
callers can distinguish an IPv6-only host from a missing host even on a system without an IPv6
route. Public web fetches and checking proxies prefer IPv4 and give a distinct refusal for an
otherwise allowed IPv6-only destination. Keep the selected address through the dial and verify TLS
against the original hostname. Keep ambient proxies out of the fetcher's transport because a proxy
can resolve the hostname again. Check each redirect the fetcher follows, even to the same host.

## Host requests and proxies

The host transport in `modules/credentials` pins HTTP connections and credentialed WebSocket
handshakes. On followed HTTP redirects, recheck the origin and addresses and drop the credential
after an origin change. Ordinary credential calls require HTTPS and public addresses. Check the
addresses of HTTP calls to the paired host against the pairing's range. The deployment's spend
service retains its origin restriction and can use private addresses and IPv6-only hosts. Requests
such as definitions downloads and exchange-rate lookups use the runtime fetch transport directly.

Scan the computer's plain requests through the full body before forwarding them. The computer's
terminal proxy refuses encrypted tunnels because it cannot inspect them. The browser proxy checks
tunnel addresses, and Chromium's route handler scans the URLs, headers and bodies it receives. Push
delivery uses the built-in public-address check and disables secret scans. Keep push on the proxy
even when the host environment lists a bypass, because the subscription supplies the endpoint.

## The fetch sandbox

Give each queued network fetch its own sandbox so a compromised fetcher cannot read another fetch's
URL or files. The server can return a reply during destruction. The queue waits for destruction to
finish or time out and sweeps leftovers before the next fetch if destruction fails or times out.
Skill files and device fetches use separate queues. The imp adapter requires configured host
addresses and runtime enforcement before it starts a sandbox with public network access, so the
network boundary holds outside the fetcher too.

The fetcher in `guests/fetch` accepts HTTP and HTTPS and sends GETs without URL credentials or
cookies from redirects. After address checks pass, try an initial HTTP URL without an explicit port
over HTTPS first. HTTP fallback requires failure before the secure connection opens. Redirects use
the scheme they name, so a redirect to HTTP cannot repeat the upgrade. Bound elapsed time, redirects
and decoded bytes so a slow server or compressed response cannot consume the queue or guest memory
without limit.

## Web fetch

The tool decision sees the host of an HTTP or HTTPS destination before any rewrite. The server
checks the URL that would go out before consulting the cache or starting a sandbox, so a rewrite to
raw content or an API gets its own secret and blocked-place checks. A fallback from a missing or
rate-limited rewrite checks the named URL too. On a gated fetch, the guest asks the server before
resolving a redirect, so a refusal stops that hop before DNS or connection. Use the blocked places
from the call's policy snapshot for those checks. The user can exempt a secret match on the initial
request by typing the named URL. The deployment can extend that exemption to redirects. The address
check still applies. Skill-file reads use the fetcher's address checks without the web tool's
server-side scans.

A URL or link can reuse a recent successful, unblocked text page by its sent or final URL. Check the
cached landing URL against blocked places so a block on the landing host still applies. A fresh
fetch skips cache reuse and still respects host pauses. Wait outside the sandbox queue so a slow
host does not delay other hosts. The server shares the pauses with declared device fetches and can
pause both the sent and final hosts after a redirect. A detected bot challenge cannot become a cache
hit. A returned image uses the session's image budget, while a binary response without text has no
stored page to reopen.

## Link IDs

Fetch and search share the numbering in `modules/connectors/src/web`, so the same URL keeps its link
ID within a session. The ID resolves through the same session's store, even if it came from search.
Calls outside a conversation session key their results by the call's run ID. A page ID names stored
text, so the assistant can read a part or find a match without contacting the site again. Keep part
boundaries intact around link tags, so the assistant can reuse a link as shown. Eviction can remove
a page while its links still resolve. Keep the invalidation check in the transaction that stores a
page and its links or the links from search, so a late reply cannot put conversation data back after
a forget.

## Web search

When configured, `web.search` sends the query and filters to the configured Kagi endpoint through
the host credential transport. Open a hit through web fetch so its checks apply. The paid tool path
checks a deployment-wide call cap that resets at local midnight, alongside the checks in
[spending](../policy/spending.md). Keep cost on the call record so it stays out of the assistant's
results. If the session is invalidated before nixie stores the hits, nixie can record the search
cost and return an error in place of the hits.
