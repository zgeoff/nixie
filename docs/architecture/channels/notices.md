# Notices

When something waits for the user, nixie sends a web push notice to every browser that asked for
one, and updates that notice as [When a notice goes out](#when-a-notice-goes-out) describes. A
notice holds a count, one fixed sentence and a link to the proposals page. Tapping it opens that
page in a new window, or moves an open window of nixie to it. When the browser refuses the move, the
tap focuses that window where it was. A notice holds no content: nothing in it names a task, a
person, an action, an amount or a time. The user's browser and its vendor's push service carry it.

Read this doc before you change the `channels` module, the `push-webpush` adapter, the service
worker or the notices page. For the sessions that a subscription belongs to, read the [API](api.md)
doc. For the stream whose records trigger a notice, read [Live updates](live-updates.md).

## How a browser subscribes

The notices page of the web client, `/notices`, turns notices on for the browser that shows it. The
page asks for the notification permission, registers the service worker, subscribes the browser to
its push service with nixie's VAPID public key, and sends the subscription to `push.subscribe`. The
permission prompt and the subscription need the tap that starts them, so notices never turn on by
themselves. `push.readKey` gives the public key, or `null` when the config has no push section, and
`push.subscribe` then answers `NOT_CONFIGURED`.

The `push_subscriptions` table keeps one row for each endpoint, which names the browser, with the
session that subscribed. A browser that subscribes again replaces its row, which takes a new
generation, and a removal that the push service's 404 or 410 asks for names the generation it read,
so a late answer about an old send never removes the row that replaced it. A revoke or a sign-out of
the session removes its rows in the same transaction, through the session hooks, so a revoked
browser gets no more notices. A `subscribe` call stores its row only if the session is still live in
the same write transaction, so a revoke that lands mid-call leaves no row. Only https endpoints are
accepted, and the page hands its subscription over again each time it loads, so a failed write or a
sign-out never leaves the page saying notices are on.

The service worker is a plain file, `service-worker.js`, because the browser loads it by its own
URL. On a push it shows the notice, and on a tap it opens or focuses a window of the app at the
notice's link. A loud notice alerts and a quiet one is silent. Both carry one tag, so a notice
replaces the one on screen. A ring's link names its call in its `ring` parameter, and the ring takes
a tag of that call's own, so it shows beside the notice and neither replaces the other. A browser
with the installed app shows the notice through the app's own notification settings.

## What a notice holds

A notice carries a count, a sentence and a link. The notifier's sentence is one of three, with the
count filled in, and a [ring](#when-a-notice-goes-out) has a fourth of its own. A count of 1 takes
the singular, as in "nixie has 1 thing for you."

| The sentence                                                             | When                          |
| ------------------------------------------------------------------------ | ----------------------------- |
| nixie has 3 things for you.                                              | items wait                    |
| Nothing waits for you now.                                               | none waits, and no stop holds |
| Model spending stopped, and every task is paused. 2 things wait for you. | the spending stop stands      |

The link is the proposals page, whatever the count, and never names an item. The count is the number
of items the proposals page lists: open proposals, unknown outcomes, an open ask to take over the
computer, and [pending vault entries](../connectors/vault.md#entries-that-wait-for-a-sign-in) that
waited past `pending_notice_after` with no sign-in. A deferred proposal counts again only when it
returns. The push payload holds the rendered text, the link and whether the notice alerts, and the
push service carries it. A test renders every notice the notifier can build and checks each against
the three sentences.

## When a notice goes out

The notifier follows the event log from its newest record at the start, so a restart sends nothing
for earlier records. Each record that changes what waits opens a batch window of `batch_seconds`,
unless one is open. When the window closes, the notifier reads the items once and decides from what
the window gathered.

| Record                                                  | Level | Through quiet hours |
| ------------------------------------------------------- | ----- | ------------------- |
| `action.outcome` with the status `unknown`              | loud  | yes                 |
| `spend.stop_tripped`                                    | loud  | yes                 |
| a new `always_ask` or `lifting` proposal                | loud  | no                  |
| `proposals.returned`                                    | loud  | no                  |
| `computer.handover_asked`                               | loud  | no                  |
| `vault.entry_unsettled`                                 | quiet | not applicable      |
| a new routine proposal, or a new memory write proposal  | quiet | not applicable      |
| an answer, a lapse, a withdrawal, a defer, a stop clear | quiet | not applicable      |
| `vault.entry_ready`, or a forgotten pending entry       | quiet | not applicable      |

- A window takes the loudest level of its records, and breaks through quiet hours when any record
  does.
- A loud window sends nothing when no item waits and no stop stands by the time it closes.
- A loud window waits while a client has shown nixie within `presence_seconds`, and checks again
  each `batch_seconds`. A client shows nixie through its `sessions.shown` beats, which the API keeps
  in memory.
- A loud window that quiet hours hold waits for their end, and sends then if an item still waits.
  Quiet hours are the `quiet_hours` setting that deferred proposals also use.
- A quiet window replaces the notice on screen when its count or its sentence changed, and only a
  new item starts one when none is on screen. A quiet window that would start a notice waits while a
  client shows nixie, and checks again each `batch_seconds`.
- While a call's state is `live`, every window that would send waits and checks again each
  `batch_seconds`, even one for a quiet replacement or for a record that breaks through quiet hours.
  Once the call ends, the window plans again by the rules above. The client shows each card on the
  call screen, as [the client](./client.md#the-call) describes.
- A record that breaks through quiet hours, and arrives while the notifier reads what waits, makes
  it plan again at once.
- nixie sends no reminder: an item that a notice counted never causes a second loud notice, unless
  it returns from a defer.

The notifier remembers the notice on screen, and a restart forgets it.

A call's ring is the one push that the notifier never sends. The calls module asks the channels
module to send it at once, loud, to every stored subscription, through quiet hours and presence
alike, because [the ring](calls.md#ringing-the-user) checks quiet hours itself. Its sentence is
"nixie is calling", and its link opens the answer screen of the call. A ring gets no retry, because
it is over in seconds, and a gone subscription is removed as for a notice. The push service keeps a
ring only for the time the ring has left, and keeps any other notice for an hour.

## When a push fails

The `push-webpush` adapter answers each send with a status. A 404 or a 410 means the subscription is
gone, and the notifier removes the row by the generation it sent to, as
[How a browser subscribes](#how-a-browser-subscribes) describes. A 429 or a 5xx is a retry, after
the wait the push service names or a default wait, and the notifier tries again up to 3 times in
all, sending only to the subscriptions that are still stored. Every other answer is a failure, and
so is a post that gets no answer or that the proxy refuses. The adapter returns each failure as a
`failed` result, which the notifier never logs. The notifier logs `channels.subscription_removed`
for a gone subscription, and `channels.send_failed` with the error's fields when a sender throws.
When the removal of a gone subscription fails, the notifier logs
`channels.subscription_remove_failed` and keeps the results of the sends, so a notice that reached
another browser still counts as delivered.

The adapter signs and encrypts each notice with the `web-push` library, which only this package
imports, and sends the request through the `fetch` the composition root passes in. An endpoint comes
from the browser, so that `fetch` sends every post through a proxy that resolves the host once and
connects only to an address it checks as public. The `fetch` passes Bun's `respectNoProxy: false`.
Without it, Bun skips even an explicit proxy for a host that `NO_PROXY` or `no_proxy` lists, so a
broad list would let a post reach a private address. The private key never appears in a record, a
log line, an error or a notice: the adapter turns every error into a status and returns nothing
else.

## Settings

The `channels.push` section of the config turns notices on:

```yaml
channels:
  push:
    client_url: https://nixie.example.org # the origin every notice links to
    vapid_public_key: <87 base64url characters>
    vapid_private_key: deployment:vapid_private_key # a settings entry of the secrets file
    presence_seconds: 120
    batch_seconds: 30
```

The private key lives in the `settings` group of the secrets file. The server reads it at start and
keeps it in every [scan for own values](../connectors/secret-scan.md#the-own-values), as it keeps
the spend gateway's token. The server refuses to start when the entry is not a 43-character
base64url key. A deployment makes the key pair once and keeps it: changing it ends every
subscription, because a browser's subscription is bound to the public key it subscribed with.

## Where the code lives

The `channels` module holds the notice, the notifier, the subscription store and the port that a
sender implements. It reads the log, the item count, presence and quiet hours through functions the
server passes in, and names no outside service. The `push-webpush` adapter implements the sender.
The composition root builds the sender in the `push_send` part, which the notifier and the ring
share, and the notifier in the `push_notices` part, which also adds the session hook that removes
subscriptions.
