# Web client

The web client shows the user's conversation with the assistant, work in progress, and decisions
waiting for the user. Nixie keeps the state that backs those views, so a browser can catch up after
a lost connection. A push notice carries a short message and a link back to the signed-in app, which
keeps conversation and approval details out of the push service.

```mermaid
flowchart LR
    B["Browser"] -->|"page request"| W["Web server"]
    W -->|"signed-in page reads"| A["Nixie API"]
    B <-->|"reads, changes and live updates"| A
    L["Event log"] --> A
    L --> N["Push notifier"]
    N -->|"encrypted notice"| P["Browser push service"]
    P --> S["Service worker"]
    S -->|"open the linked page on tap"| B
```

A thread groups the records of the conversation or of one task. A topic names a group of API reads
that the web client needs to refresh after a change. A service worker is browser code that can show
a notification while the app is closed.

The [API](./api.md) owns the client contract. [Devices and sign-in](./auth.md) covers the sessions
that grant access. The [event log](../core/event-log.md) owns the records and the views of state
derived from them.

## Page reads and live updates

Keep rendered pages out of HTTP caches because their HTML can contain conversation data. The
renderer in `apps/web/src/client` uses the page request's session cookie as a bearer token, so its
API reads have the browser's authority. Once the page loads, the browser calls the same API at the
same-origin `/rpc` path with its session cookie. If the API refuses the session during a server
render, check again in the browser before showing enrolment. A launch can omit the cookie from the
first navigation even when the browser holds a valid session.

A thread page pairs its records with the log sequence it read at. Follow from that sequence, even
for an empty page, so records committed between the read and the live connection still arrive. The
API pages backwards for earlier history and can reach past a page boundary to include the call that
produced a tool result. If the browser loses a thread stream after receiving a record, resume from
the last record and merge pages and live records by sequence so each record appears once. The API
checks the session before opening the stream and ends it on a revocation for that session. Keep the
start at or before the log position captured before the session check, so the stream catches a
revocation committed just after the check.

A signed-in tab shares its live feed across routes. Keep the outgoing stream during a handoff until
its replacement listens for commits, so topic changes still reach the tab. The feed signals topic
changes even on pages without a thread. Cancel an in-flight read before refreshing its topic, so the
refresh gets state from after the change. On reconnect or a first open without an active stream,
invalidate all topics because the API replays thread records and sends topic changes as they happen.
The browser reconnects when a stream stalls or the tab becomes visible again. If the stream
repeatedly fails to open, mark the feed unavailable and invalidate topics periodically until a
stream opens.

The shared screen at `/device` reads its layout and display events in the browser through a separate
feed. The API checks an allowlist for screen-only RPC calls, and a full session needs a registered
device to use that feed. Keep the screen apart from the signed-in shell so it can load without
reading conversation state. When signed-in tabs share a channel, one tab normally keeps the device
feed open and relays its state. Without that channel, tabs connect individually.

## Conversation and activity

The conversation and task views show messages beside the recorded activity of each step, so the user
can inspect tool inputs, results and outcomes. The thread finds approval cards from its records and
reads their current state from the API. Use that state for the card even when the assistant says the
action is done. Toast dismissal belongs to the browser. The digest follows the API.
[Approvals](../policy/approvals.md) covers what the user authorizes.

The thread asks for clipped payloads on page reads and on the stream. Expanding a clipped result
makes a separate authorized read, and a failed expansion keeps the clipped value. Apply forgetting,
expiry and reply cancellation to records already on screen, so a live notice can clear text or mark
a reply void without a reload. When the stream reports a log reset, drop older thread records and
refresh the browser's reads. [Forgetting](../core/forgetting.md) covers what happens to the stored
text.

The outbox stores unconfirmed sends in the browser. A thread record with the same client message ID
replaces the pending row on screen. Keep that ID on retry so the server can recognize a send whose
acknowledgement was lost. The outbox backs off on unanswered sends and holds stale sends for the
user to resolve. When the view identifies forgotten outbox entries, remove them from storage and the
view.

## Push subscriptions and notices

Keep the permission prompt on the user's tap. The Notices page reports notices on after nixie
accepts the browser's subscription. When permission is granted and the browser already holds a
subscription, the page sends it again so it can recover from a failed write or a sign-out. With push
unconfigured, the API returns no public key and refuses subscription writes. It requires HTTPS
endpoints and checks the session again inside the write transaction, so a concurrent revocation
cannot leave a new row behind. Revoking a session deletes its subscriptions in the same transaction.

The notifier in `modules/channels` batches changes and counts what still waits at send time, so a
proposal settled during the wait can drop out of the notice. The notifier counts proposals due for
review in the digest, unknown action outcomes, an open computer handover and pending vault entries
flagged as overdue. A standing spending stop changes the text. The notifier starts at the log head
and keeps its pending batch and any active notice in memory, so a restart clears both.

Use recent heartbeats from visible signed-in pages for presence, since a background stream can stay
connected after the user leaves. Presence can delay a new notice while a quiet update can still
replace a notice already sent. A live call delays ordinary notices. During quiet hours, delay loud
notices unless an unknown action outcome or a spending stop triggered the batch. Rings share the
push sender and use a separate notification tag and a link to the call. [Calls](./calls.md) covers
ringing and call state.

The adapter in `adapters/push-webpush` signs and encrypts the notice. Keep the payload to short
status text, a link and an alert flag because the browser can show it outside the signed-in app.
Send through the checked outbound proxy because the endpoint comes from the browser. If the push
service says a subscription is gone, delete it by endpoint and registration version, so a late
response cannot remove a newer registration. Before a retry, reread subscriptions and what still
waits. The service worker replaces ordinary notices under one tag. When the user taps an ordinary
notice, the browser opens the proposals page and reads details from nixie.
[Outbound requests](../connectors/outbound-requests.md) covers address checks.
