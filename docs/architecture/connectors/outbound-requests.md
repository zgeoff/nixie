# Outbound requests

nixie checks destination addresses for web tools, the computer and push subscriptions. When nixie
checks an address, it connects to that address so a later DNS answer cannot change the destination.
The assistant fetches pages in a disposable sandbox and searches through a provider on the host.
Both tools return content from outside nixie. The assistant can open a link by its ID in the same
session.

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
TLS. The assistant can reopen a URL from the session with a link ID such as `L12`.

Before you change how web tools, the computer or push delivery send requests, trace the affected
path in the diagram with the code open. Check each handoff against the rules below.

See the [decision point](../policy/decision-point.md) for which tool calls can proceed,
[credentials](./credentials.md) for who holds and sends keys, and [sandboxes](./sandboxes.md) for
the isolation nixie enforces even when a guest program misbehaves.

## Address checks

Refuse the host if the lookup returns no addresses or if any address fails the caller's check, even
when another address could connect. For public destinations, reject built-in special-use and private
ranges and any deployment ranges the caller supplies. Apply the IPv4 rules to addresses embedded in
recognized IPv6 forms so the check still rejects private IPv4 addresses.

The resolver tries the IPv6 records when the system lookup fails with a missing-address error, so
callers can distinguish an IPv6-only host from a missing host even on a system without an IPv6
route. For public web fetches and requests through proxies that check addresses, prefer IPv4 and
report a distinct error when an otherwise allowed destination has only IPv6 addresses. Keep the
selected address through the dial and verify TLS against the original hostname. Keep ambient proxies
out of the fetcher's transport because a proxy can resolve the hostname again. Check each redirect
the fetcher follows, even to the same host.

## Host requests and proxies

The host credential transport pins HTTP connections and credentialed WebSocket handshakes. On
followed HTTP redirects, recheck the origin and addresses and drop the credential after an origin
change. Ordinary credential calls require HTTPS and public addresses. Check the addresses of HTTP
calls to the paired host against the pairing's range. Keep the origin restriction for the
deployment's spend service, which can use private addresses and IPv6-only hosts. Use the runtime
fetch transport directly for requests such as definitions downloads and exchange-rate lookups.

Scan the full body of the computer's unencrypted requests before forwarding them. The computer's
terminal proxy refuses encrypted tunnels because it cannot inspect them. The browser proxy checks
tunnel addresses, and Chromium's route handler scans the URLs, headers and bodies it receives. Push
delivery uses the built-in public-address check and disables secret scans. Keep push on the proxy
even when the host environment lists a bypass, because the subscription supplies the endpoint.

## The fetch sandbox

Give each queued network fetch its own sandbox so a compromised fetcher cannot read another fetch's
URL or files. The server can reply while it destroys the sandbox. Wait for destruction to finish or
time out before taking the next fetch from the queue. If destruction fails or times out, clean up
what remains before the next fetch. Skill files and device fetches use separate queues. The imp
adapter requires configured host addresses and runtime enforcement before it starts a sandbox with
public network access, so the network boundary holds outside the fetcher too.

The sandboxed fetcher accepts HTTP and HTTPS and sends GETs without URL credentials or cookies from
redirects. After address checks pass, try an initial HTTP URL without an explicit port over HTTPS
first. HTTP fallback requires failure before the secure connection opens. Follow redirects using the
scheme in the redirect URL, including HTTP. Bound elapsed time, redirects and decoded bytes so a
slow server or compressed response cannot consume the queue or guest memory without limit.

## Web fetch

When deciding whether to allow the tool call, use the host in the original HTTP or HTTPS URL. Before
checking the cache or starting a sandbox, have the server check the URL it would fetch for secrets
and blocked sites. Apply those checks to rewrites to raw content or an API. If the rewritten
destination is missing or rate-limited, check the original URL before falling back to it. On a gated
fetch, have the guest ask the server before resolving a redirect so the server can refuse the
redirect before the guest looks up an address or connects.

A deny rule with only destinations, such as the rule that holds the places the user blocked, blocks
a site. Use the deny rules from the call's policy snapshot for those checks. The user can exempt a
secret match on the initial request by typing the named URL. The deployment can extend that
exemption to redirects. The address check still applies. Skill-file reads use the fetcher's address
checks without the web tool's server-side scans.

When fetching a URL or link, look up a recent successful text response by the URL sent or the final
URL. Before reusing the page, check its final URL against those deny rules so a block on the landing
host still applies. Skip the cache for a fresh fetch and honor any pause for the host. Wait outside
the sandbox queue so a slow host does not delay other hosts. The server shares the pauses with
declared device fetches and can pause both the sent and final hosts after a redirect. Never serve a
detected bot challenge from the cache. Count returned images against the session's image budget. The
assistant cannot reopen a binary response without text as a stored page.

## Link IDs

Give each URL one link ID per session. Fetch and search draw those IDs from the same sequence.
Resolve fetch and search link IDs through the same session's store. For a call outside a
conversation session, use the call's run ID as the key for its results. With a page ID, the
assistant can read or search the stored text without contacting the site again. Keep part boundaries
intact around link tags, so the assistant can reuse a link as shown. Eviction can remove a page
while its links still resolve. Keep the invalidation check in the transaction that stores a page and
its links or the links from search, so a late reply cannot restore data the user told nixie to
forget.

## Web search

When web search is configured, `web.search` sends the query and filters to the selected Kagi
endpoint through the host credential transport. Open a hit through web fetch so its checks apply.
For paid calls, enforce a deployment-wide call cap that resets at local midnight, alongside the
checks in [spending](../policy/spending.md). Keep cost on the call record so it stays out of the
assistant's results. If the session is invalidated before nixie stores the hits, nixie can record
the search cost and return an error in place of the hits.
