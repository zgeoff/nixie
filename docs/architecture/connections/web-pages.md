# Reading a web page

The assistant can follow a link, read part of a page and come back for more. The server keeps a copy
with the [transcript](../assistant/conversation.md), the history the model is working from. The
website can change between requests, so reading another part of that page and fetching the address
again have different meanings.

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

Suppose the assistant finds a departure time on a ferry timetable. Opening the same address again
soon afterwards can bring back a recent successful copy, even if the assistant uses the address it
reached after a redirect. A failed response doesn't stand in for a later visit.

To read the conditions next to that departure, the assistant can ask for more of the page by its ID.
That reads the same text the assistant searched. A change to the live timetable can't move a
different sailing into the same position.

The server can drop that text to make room for more pages. It can still tell the assistant that the
page was dropped. When the transcript ends, the server clears its pages and links. The words the
assistant already read remain part of the [conversation](../assistant/conversation.md).
