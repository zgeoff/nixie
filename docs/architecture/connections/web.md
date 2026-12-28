# Keeping a browser up to date

The user can answer a question on one device while another sleeps. When the second device wakes up,
it needs to know which answers the server still accepts and which words the user has since
forgotten. The browser follows changes to learn when to read again. It gets the current answer from
the same operation it used to open the page.

```mermaid
flowchart LR
    Log[Event log] -->|Recorded changes| Feed[Live feed]
    Work[Work in progress] -->|Previews| Feed
    Feed -->|Change or reconnect| Page[Page]
    Page -->|Read again| Operation[Operation]
    Operation -->|Current view| Page
    Feed -->|Preview| Line[Working line]
```

The [event log](../platform/event-log.md) orders the changes. The
[device session](../policy/devices.md) determines whether the browser can still follow them. A
[card](../policy/cards-and-answers.md) can stay on screen after another device has answered it, so
the server checks the answer even when the page has just caught up.

## A gap in the feed

The server starts listening for changes and for the session to end or lock before it opens the feed.
It checks the session again after setting up the read. Otherwise a sign-out between the first check
and the start of the watch could leave a browser listening after it lost access.

A fresh feed starts at the head of the log. On reconnect the browser can ask for events after the
last one it received. A preview, such as what the assistant is doing now, has no place in that
sequence. The server can send a current preview when the feed opens, but it can't replay the ones
the browser missed.

If a proxy buffers the response, updates can arrive late even while the stream stays open. The
browser can fall back to repeated reads. It groups changes that arrive together to avoid reading the
same page for each one. A reader that holds erased words can drop them immediately, before the next
read finishes.

## A message without a reply

If the browser loses the response to a post, even the presence of the same words in the conversation
can't settle whether the user sent them twice. The tab keeps the [action key](../policy/actions.md)
with the unsent message and looks for the result before trying again. It keeps messages about the
same thing in order while it waits to retry. A message that needs the user's help can wait
separately.

## A screen in a shared room

A [wall screen](../../guides/wall-screen.md) has its own session. Anyone nearby can tap it, so a tap
carries information from the display and supplies no proof that the user approved anything.

The assistant keeps the files of a widget together as a project. Edits build on the newest
[revision](../platform/settings-and-versions.md), but the screen keeps showing the published one.
This lets the assistant preview a draft or put an earlier revision back on the wall without losing
later edits.

Two instances of the same widget can show different things. A timetable might use a different stop
on each screen. Before publishing, the server checks the inputs of every active instance against the
chosen revision. If even one stop no longer fits, the server changes none of the screens.

The screen can show a page the assistant wrote. The frame requests its files without a session.
Instead the server issues a random ticket for the particular page or picture on that screen. On each
request the server checks that the session is still open and the screen still shows the item. A page
can refer to the files of its widget revision and its declared pictures and packages. Switching the
display can therefore withdraw access to a file even when the tablet still knows its address.
