# Reading a web page

The assistant can follow a link, read part of a page and come back for more. The server keeps the
page for the transcript that asked for it. The website can change between requests, so reading
another part of that page and fetching the address again have different meanings.

```mermaid
flowchart LR
    Address[Address or link] --> Check[Destination check]
    Check -->|Allowed| Site[Website]
    Site -->|Redirect| Check
    Site -->|Page| Reader[Sandbox reader]
    Reader --> Page[Page in this transcript]
    Page -->|Selected parts| Model[Model]
    Page -->|Link| Address
```

The [network](../policy/outside-access.md) controls where a request can go. A
[sandbox](../platform/sandboxes.md) reads the page so the server doesn't have to interpret a site's
markup in its own process.

## Permission after a redirect

The [rules](../policy/rules.md) have judged the first address by the time the request starts. Each
redirect needs a fresh destination check. If the next site needs approval, the fetch stops. The
assistant can ask to fetch that destination in its own right. Otherwise a site the user allows could
choose another site on the user's behalf.

The server checks for secrets before recording a refusal that names the address. Even the host name
can contain one. When the server makes an exception for an address the user typed, it has to
establish where the address came from. Quoting the address in a tool call proves nothing about who
supplied it.

## Reading by address or page ID

Within a transcript, a recent successful response can answer another request for either the original
address or the address after redirects. A failed response doesn't stand in for a later visit.
Reading by page ID instead uses the stored text, so the offsets of a match still point into the same
document.

The server can drop that text to make room for more pages. It can still tell the assistant that the
page was dropped. When the transcript ends, the server clears its pages and links. The words the
assistant already read remain part of the [conversation](../assistant/conversation.md).
