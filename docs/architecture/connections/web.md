# Keeping a browser up to date

The user can answer a question on one device while another sleeps. When the second device wakes up,
it needs to know which answers the server still accepts and which words the user has since
forgotten. The server sends a signal when something changes. The browser then asks for the current
view, so an old signal can't bring back an earlier answer.

The web client supports current evergreen browsers.

```mermaid
flowchart LR
    Log[Event log] -->|Recorded changes| Feed[Live feed]
    Work[Work in progress] -->|Previews| Feed
    Feed -->|Change or reconnect| Page[Page]
    Page -->|Read again| Server[Server]
    Server -->|Current view| Page
    Feed -->|Preview| Line[What the assistant is doing]
```

The [event log](../platform/event-log.md) orders the changes. The
[device session](../policy/devices.md) determines whether the browser can still follow them. A
[card](../policy/cards-and-answers.md) can stay on screen after another device has answered it, so
the server checks the answer even when the page has just caught up.

## A gap in the feed

If the user signs out while a browser is opening a feed, the browser could miss the sign-out. The
server starts watching for the session to end or lock, then checks that the browser still has access
before sending anything.

A new feed starts with changes that happen from then on. On reconnect the browser can ask for events
after the last one it received. A preview, such as what the assistant is doing now, has no place in
that sequence. The server can send a current preview when the feed opens, but it can't replay the
ones the browser missed.

If a proxy buffers the response, updates can arrive late even while the stream stays open. The
browser can fall back to repeated reads. It groups changes that arrive together to avoid reading the
same page for each one. A page can hide forgotten words before the next update arrives.

## A message without a reply

Suppose the user presses Send just as the train enters a tunnel. The message might already be in the
conversation. Looking for the same words wouldn't settle it because the user could have written them
twice.

The tab keeps a unique [key](../policy/actions.md) with the message. When the connection returns, it
can use that key to ask what happened to this particular attempt before trying again. The browser
keeps related messages in order as it retries. A message that needs the user's help can wait
separately.

## A screen in a shared room

A [wall screen](../../guides/wall-screen.md) has its own session. Anyone nearby can tap it, so a tap
carries information from the display and supplies no proof that the user approved anything.

A tap goes to the
[thread that placed the page](../assistant/threads.md#news-goes-back-to-its-thread). When the user
placed it, such as by restoring a layout, it goes to the thread that published the widget, so the
page's buttons keep working. A placing thread that has ended still counts, and nobody hears the tap,
because the publisher did not ask for that page to be there.

A widget is a small page the assistant makes for the screen, such as a bus timetable. The assistant
keeps its files together as a project. Edits build on the newest
[revision](../platform/settings-and-versions.md), but the screen keeps showing the published one.
This lets the assistant preview a draft or put an earlier revision back on the wall without losing
later edits.

When the assistant places a page in a region for a set time while the screen is offline, the server
starts its timer when the screen reconnects.

Two screens can use the same timetable for different stops. Before publishing a change, the server
checks that the revision still accepts the settings on every screen using it. If even one stop no
longer fits, the server changes none of the screens.

The widget doesn't get the screen's sign-in. The server issues a ticket for a particular page or
picture on that screen. On each request the server checks that the session is still open and the
screen still shows the item. A page can refer to the files of its widget revision and its declared
pictures and packages. Switching the display can therefore withdraw access to a file even when the
tablet still knows its address.

The server fetches a widget's declared data sources, including sources on a private network. When
the assistant publishes or places a widget, nixie checks the declared address and network range
against the user's [rules](../policy/rules.md). To refresh the data, nixie uses the same address and
range under the
[rules for background work](../policy/outside-access.md#when-theres-nobody-to-answer).
