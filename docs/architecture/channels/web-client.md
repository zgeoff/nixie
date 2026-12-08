# The web client

The web client is the app the user opens in a browser or installs on a phone: the conversation, the
approvals, the tasks, memory and every other page. It reads each page's data from the API, and keeps
the data under a topic current from one live stream of the log per tab, which carries the records of
the thread on screen and the names of the topics whose data changed. The client builds each view
from the API's records of the log, with no model in between, so what the user sees is what nixie
recorded. Outside the client, nixie reaches the user through web push, and a push holds at most a
count, a link and whether it alerts, never what waits, because the push service belongs to the
browser vendor and sits outside hardware the user controls, as
[decision 0006](../../decisions/0006-own-client.md) records.

A topic is a name, such as `approvals` or `tasks`, that covers a group of the client's reads; the
API sends a topic's name when a record changes the data under it. The presence beat is the call a
visible page makes each minute to tell the API that the user is looking at the client. The outbox
holds each message the user sends until the API confirms it.

[The API](./api.md) owns the contract, the stream's server side and which records change which
topic. [Auth](./auth.md) owns sign-in, the session cookie and devices. [Calls](./calls.md) owns
ringing the user and the call screen. [Feature switches](../platform/feature-switches.md) owns what
a page shows while its feature is off.

## Server-rendered pages

The web server renders each page on the server, then the browser takes it over and calls the API
itself. A server render that reads from the API forwards the session cookie of the request it serves
as a bearer token, when there is one, and adds no credential of its own, so a render carries exactly
the authority of the browser that asked for it. The device page reads nothing on the server, and
asks for its data from the browser. The browser bundle holds no API address and no session handling:
the browser calls `/rpc` on the client's own origin, which the deployment routes to the API, as
[deployment](../platform/deployment.md) describes.

A rendered page holds the user's conversation, so the web server marks every page the router renders
`private, no-store` and varies it on the cookie, and no cache between the browser and the web server
may keep one. No page may be framed. Outside the device page, a page's own frames hold inline
documents only, such as the HTML body of a mail on an approval card, which runs no script and makes
no remote request, so a stranger's markup can only draw. The device page's frames hold sandboxed
pages of the client's own origin, which run scripts and reach nixie only through the device page.

## The live stream

Each tab holds one log stream while a signed-in page or a conversation view holds it, and closes it
once the last one leaves. It lives above every page, so a route change between signed-in pages keeps
it open. The stream follows the thread of the newest view on screen, or no thread while no page
shows one. When the user moves to another thread, the client opens the new stream beside the old one
and closes the old one only once the new one opens, so a switch never closes an open stream before
its replacement is ready. The device screen and the computer view hold streams of their own, apart
from this one.

A thread's stream asks to start after the sequence the page read at, and on a reconnect after the
last record it delivered, and [the API](./api.md#the-live-stream) owns where a stream starts. The
API sends keepalives into a quiet stream, and the client fails a stream that sends nothing for
several keepalive periods, because a connection a sleeping phone dropped reports no error. A page
that becomes visible again, or a browser that comes back online while the page is visible,
reconnects at once instead of waiting out the backoff.

## Topics

Every read that the stream keeps current sits under a topic: each topic is the root of the client's
query keys for one area of the API, one to one. When a `changed` event names a topic, the client
marks every query under it stale, so each one in use reads again, and cancels a read already in
flight first, because that read may hold the state from before the change. Put each new read that
must stay current under the topic of its area. A read outside every topic, such as the conversation
page or the session list, never refreshes from a `changed` event. A read that changes with no write,
such as the task list at the time a task wakes, also reads again at the time its answer names.

Each first open of a stream, and each reconnect, reads every topic again, because the client cannot
know what changed while it had no stream. A new view's stream that replaces one still open skips
that read, because the old stream covered the gap.

## The conversation view

The conversation view merges its page of records with what the stream delivers, by sequence. A view
shows a record as the API sends it, with these changes, each of which a later record asks for:

- A record a forget erased shows as removed: its message text, its tool call's input and output, and
  its error text go, and the tool's name and outcome stay, so the call still reads as a call that
  ran.
- A record an expiry removed shows the same way, marked as expired.
- A reply that a later record voided, or that a failed or interrupted step wrote, shows as voided,
  with the reason.
- A summary from a model session that a later record invalidated loses its text.
- A conversation reset that the stream delivers hides every record before it, and the client marks
  every query stale, because everything the client holds from before the reset may hold erased text.

[Forgetting](../core/forgetting.md) owns what a forget destroys on the server. The client's part is
to hide the text in what it shows and drop it from what it stores. A page in memory still holds the
text until it is read again or its view leaves. The view drops its page when it leaves, and each
earlier page it loads leaves with the view, because a cached page holds text that a later forget
erases.

The view asks for long payload values clipped, and loads a whole value only when the user asks for
it. A loaded value lives in memory only, and drops out of what the view shows when its record is
forgotten.

## When the stream is down

The client retries a failed stream with a backoff that doubles up to a cap. After 3 failed opens in
a row, it reports live updates unavailable and marks every topic stale each minute until a stream
opens. A stream that opens and then drops starts the count again. A session that the API revoked
keeps failing, so it stays unavailable.

The client has no offline mode for pages. The service worker handles push only and caches nothing,
and every page renders on the server, so a browser with no network loads no new page. What the
client keeps on the device across a reload is the outbox.

## The outbox

The client gives each message a random client message ID when the user sends it, and keeps the
message, with the time and time zone it was written in, until the API answers with its sequence. The
API writes one message per client message ID and answers a repeat of the same message from the same
session with the first sequence, so a retry after a lost answer, or two tabs that send the same
stored message, never write it twice. The API checks a repeat against the first record itself and
keeps no hash of the text, because a hash would outlive a forget. Keep that ID with the message
across every retry.

The outbox keeps each unconfirmed message's text in local storage and its images in IndexedDB, so a
reload or a closed tab keeps the message. The images are written after the text, so a reload between
the two can bring back the text without them. The outbox parses its stored messages as one list
against the current contract, and drops the whole list unsent when it fails.

A send the API did not answer retries on its own with a growing backoff, and at once when the page
becomes visible or the browser comes back online. A send the API refused waits for the user to retry
it, until a reload sends it again, unless the API refused its audio. A message that has gone stale
by its next attempt, because the user wrote it too long ago, is held for the user to send or
discard, and once the user sends it, it retries on its own.

The outbox drops a message from memory and storage when the user discards it, when the view shows a
forget of it, and when the view's stream delivers a conversation reset after it. A discard reaches
the other tabs through local storage, and each tab checks for one just before it sends, so a discard
stops every send that has not started yet.

## Presence

A visible signed-in page calls `sessions.shown` when it becomes visible and each minute while it
stays visible. The API keeps the time of each session's newest beat that reached it in memory, and
counts the user as present while any beat lies within the presence window of the push config. An
open stream never counts as presence, so a tab that goes hidden, a phone that sleeps or a session
that is revoked holds a notice back only until its last beat ages out of the window. The device page
sends no beat, so a screen in a shared room never holds a notice back.

Keep the presence window above the one-minute beat. A shorter window lets a loud notice through
while the user is looking at the client. A restart of the API forgets every beat, and the next beat
that reaches the API restores presence.

## Push notices

```mermaid
flowchart LR
  page[Notices page] -->|subscribe| api[API]
  api --> store[(Subscriptions)]
  log[(Log)] --> notifier[Notifier]
  notifier -->|count and link| proxy[Checking proxy]
  store --> notifier
  proxy --> service[Browser's push service]
  service --> worker[Service worker]
  worker -->|tap| client[Client page]
```

Push is on when the deployment config has a `channels.push` section, which holds the VAPID public
key and names the secrets entry that holds the private key. With none, the API refuses a
subscription. The browser asks for permission to show notices only in answer to a tap, so the user
turns notices on with one on the notices page.

The API stores a subscription in a write transaction that checks the caller's session is still live,
so a sign-out that commits first leaves no row behind. A subscription whose endpoint is already
stored replaces that row, whichever session stored it. A sign-out or a revoke deletes the session's
subscriptions in the transaction that ends it. A session that lapses at the idle limit keeps them,
so they still get notices. Each visit to the notices page hands the browser's subscription to the
API again, so the page says notices are on only once the API has taken the subscription on that
visit.

The notifier follows the log from its newest record at start, and reacts to each record that adds or
takes away an item that waits for the user. A restart forgets the open window and which notice the
notifier last sent, so a record written before the start triggers no notice, though a later notice
counts its item. The records within one batch window of the push config make one notice, as loud as
the loudest record in the window. When the window closes, the notifier counts what waits now, and
decides:

- A record that adds an item makes a loud window, except a memory write, a routine proposal or a
  pending vault entry, which makes a quiet one. A record that takes an item away makes a quiet one.
- A loud window waits while the user is present, and waits out quiet hours unless an unknown outcome
  or the spending stop is among its records.
- While a notice the notifier sent stands, a quiet window replaces it whenever its count or sentence
  changed, even while the user is present, so a notice that shows a count that is gone gets
  replaced.
- With no notice standing, a quiet window sends only for a new item while something waits, and waits
  while the user is present.
- A live call holds back each send that has not started, as [calls](./calls.md) describes.
- A deferred proposal leaves the count until it returns.

Each send attempt, a retry included, counts again and checks for a live call just before it sends,
so a proposal settled during a wait leaves the count. A loud notice is never sent once nothing waits
and no spending stop stands. A notice goes to every stored subscription, whichever session stored
it, and counts as sent once one push service takes it. When a push service answers that a
subscription is gone, the notifier tries to remove that row and only that row: the removal names the
row's generation, so it never deletes a newer subscription under the same endpoint. The notifier
retries a subscription whose push service asks for one a bounded number of times, and reads the
stored subscriptions again before each retry, so it never retries one revoked during the wait and
sends to a replacement under the same endpoint. A ring gets no retry.

Keep the payload to what names no item, because the push service reads it. Every notice holds
exactly 3 fields: a fixed sentence that names at most a count and whether the spending stop stands,
a link to the proposals page, and whether it alerts. A call's ring is the one other push, with its
own sentence and a link to the call's answer screen. Each push leaves through a proxy that resolves
the endpoint's host once and connects only to an address it checked as public, because the endpoint
is the browser's word, as [outbound requests](../connectors/outbound-requests.md) describes. Each
notice sets a short time to live, after which a push service drops it undelivered, because a notice
held that long counts items that may be gone. A ring sets a time of its own.

The service worker shows every notice under one tag, so a new notice replaces the one on screen, and
a quiet one replaces it without an alert. A ring takes a tag of its own, so no notice replaces it. A
tap on a notice opens its link in a window of the client that is already open, or in a new one.

## The device screen

A browser whose session holds a device follows that device's screen through the device form of the
live stream; [auth](./auth.md) owns devices and their sessions. The device page, which runs full
screen on the device, holds its own device stream. The device stays online while a device stream is
open and for a grace period after the last one closes. Each stream that opens tells the server the
size of the screen, and the server uses the newest stream's size unless a tab asked for a resize, so
two tabs with their own streams would each replace the other's size.

The app's signed-in pages therefore share one device stream per browser while the devices feature is
on: one tab holds it, chosen through the browser's lock manager or, with none, over a channel
between the tabs, and it sends what it shows to every other tab. Over the channel, two tabs can hold
the stream for a moment before one gives it up. When the holding tab closes, the next waiting tab
takes the stream. A browser with no channel between its tabs holds a stream in each.
