# Web client

The web client shows the user's conversation with the assistant, work in progress, and decisions
waiting for the user. Nixie keeps the state that backs those views, so a browser can catch up after
a lost connection. Send a short message and a link to the signed-in app so conversation and approval
details stay out of the push service.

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

Before editing the web client or the server code it uses, find the affected path in the diagram.
Trace the page read, live update or push notice through the code. Check the rules for that path.

A thread groups the records of the conversation or of one task. A topic is the name for a group of
API reads that the web client needs to refresh after a change. A service worker is browser code that
can show a notification while the app is closed.

See the [API](./api.md) for the client contract, [Devices and sign-in](./auth.md) for the sessions
that grant access, and the [event log](../core/event-log.md) for records and the views of state
derived from them.

## Page reads and live updates

Keep rendered pages out of HTTP caches because their HTML can contain conversation data. The
renderer uses the page request's session cookie as a bearer token, so its API reads have the
browser's authority. Once the page loads, the browser calls the same API at the same-origin `/rpc`
path with its session cookie. If the API refuses the session during a server render, check the
session in the browser before showing enrolment. The browser can omit the cookie from the first
request on launch even when it holds a valid session.

Follow the thread from the log sequence returned with the page, even if the page is empty, so
records committed between the page read and the stream opening still arrive. The API pages backwards
through history and can include the call that produced a tool result even if the call falls outside
the page. If the browser loses a thread stream after receiving a record, resume from the last record
and merge pages and live records by sequence so each record appears once. The API checks the session
before opening the stream and closes the stream if that session is revoked. When opening a stream on
the API, start at or before the log position captured before the session check so the stream catches
a revocation committed just after the check.

A signed-in tab shares its live feed across routes. Keep the old stream open until its replacement
starts listening for commits, so the tab keeps getting topic changes during the swap. The feed
signals topic changes even on pages without a thread. Cancel an in-flight read before refreshing its
topic, so the refresh gets state from after the change. Invalidate all topics each time a stream
opens, including a replacement and a reconnect, because the API sends topic changes as they happen
and replays only thread records. A change committed while the replacement subscribes reaches only
the old stream, and the feed can close the old stream before that change arrives. The read on open
is then the only way the tab gets that change. The browser reconnects when a stream stalls or the
tab becomes visible again. If the stream repeatedly fails to open, mark the feed unavailable and
invalidate topics periodically until a stream opens.

The shared screen at `/device` reads its layout and display events in the browser through a separate
feed. The API checks screen-only RPC calls against an allowlist and requires a registered device
when the client uses a full session to open that feed. Keep the screen apart from the signed-in
shell so the browser can load the screen without reading conversation state. When signed-in tabs
share a channel, one tab normally keeps the device feed open and relays the device state. Without
that channel, tabs connect individually.

## Device screens and previews

Use the same web components for the live screen and `device.preview`. Both choose a full-screen show
first, then a layout with content or a background, then the idle scene. The live screen keeps a
covered layout mounted so its pages keep their state. A preview draws only the visible content.

The assistant can place one widget instance in several regions. Each view has its own local state.
Keep the instance ID in the layout so restoring a saved layout uses the current publication and
inputs. Update the inputs in place. When the assistant publishes a revision, replace the frame and
reject events from the previous one.

The assistant uses `widget.read` to compare saved inputs with the last inputs each mounted view
received. The browser reports which handlers the page registered. The server matches each report to
inputs it sent on that device stream and includes the region’s recent errors. With
`widget.set_inputs`, the assistant learns how many views reported and how many listen for input
changes. A listener can still fail to redraw the page.

The server keeps reports in memory and drops them when the view closes, the stream ends or the
region changes to another page. Several tabs can share a device stream, so the server expires a
silent view even when another tab keeps the stream open.

The assistant edits a private project and previews the draft before publishing it. Check the draft
against every active instance, including those off screen. If an input no longer fits, leave every
screen on the previous publication. The assistant can change the inputs and retry.

Use the shared grid for both previews and live screens. A preview loads its assets from one revision
and uses sample or retained data. It makes no live requests. A whole-screen preview needs the
connected device's dimensions and pixel ratio. The sandbox waits for images, frames and fonts before
taking the picture. Use the preview to check what the sandbox drew.

Send a transient message only to mounted views. Tell the assistant how many placements the server
tried to reach. Only an event from the widget can confirm that its code acted on the message.

See the [client API](api.md) for device access and
[the upgrade guide](../../runbooks/upgrades.md#upgrade) for the one-time layout reset.

## Conversation and activity

The conversation and task views show messages beside the recorded activity of each step, so the user
can inspect tool inputs, results and outcomes. Use the thread records to find approval cards, and
read their current state from the API even when the assistant says the action is done. Keep toast
dismissal in the browser and use the API's state for the digest. See
[Approvals](../policy/approvals.md) for what the user authorizes.

With an [activity profile](../../guides/loop-harness.md#show-what-the-assistant-is-working-on), the
web client shows one temporary line beside the spinner across visible tabs on the same thread. Each
visible tab requests the line with `activity: true` on `live.follow`. Send the line as a plain text
event without a replay cursor. Keep it out of the log and the assistant’s context.

On longer turns, give the activity model the persona and a few recent tool calls and results from
this turn. Scrub known secrets before clipping the details. Run one tool-free request in a fresh
sandbox per update. Refresh only for new activity. The assistant keeps working even if the request
fails.

Clear the line when the user needs to approve or deny a request, forgets the source, loses access or
leaves the thread. When work ends or the last viewer leaves, cancel the request and discard late
replies.

The jobs page lists each job's tools beside what created it, so the user can judge a job's rule
change card against the job. An approved card for a job's rule changes offers **Undo**, which calls
`rules.undoTaskRules` as a checked action and shows each rule that the undo left because it changed
since.

Request clipped payloads on page reads and on the stream. When the user expands a clipped result,
make a separate authorized read. If the read fails, keep the clipped value. Apply forgetting, expiry
and reply cancellation to records on screen so a live update can clear text or mark a reply void
without a reload. When the stream reports a log reset, drop older thread records and refresh the
browser's reads. See [Forgetting](../core/forgetting.md) for what happens to the stored text.

The outbox stores unconfirmed sends in the browser. Replace a pending row on screen when a thread
record has the same client message ID. Keep that ID on retry so the server can recognize the send if
the browser missed the acknowledgement. The outbox backs off on unanswered sends and holds stale
sends for the user to resolve. When the browser identifies forgotten outbox entries in the view,
remove them from storage and from the screen.

The composer marks each span of a message as `typed`, `pasted` or `dropped` from the browser's input
type, and sends the spans with the text. Every input that is not a paste or a drop counts as typed,
undo, prediction and keyboard dictation included. When the spans do not cover the text from start to
end, or an edit has no input event, the server and the client mark the whole message as typed. The
assistant reads each pasted or dropped span inside a block that marks it as untrusted, and reads
typed spans as plain text.

## Push subscriptions and notices

Prompt for permission when the user taps. On the Notices page, show that notices are on after nixie
accepts the browser's subscription. When the user has granted permission and the browser has a
subscription, send the subscription again to recover from a failed write or a sign-out. When push is
unconfigured, the API returns no public key and refuses subscription writes. Require HTTPS
endpoints. Check the session again inside the write transaction so a concurrent revocation cannot
leave a new subscription behind. When revoking a session, delete its subscriptions in the same
transaction.

Batch changes and count what still needs attention when sending the notice so the notifier can leave
out proposals settled in the meantime. The notifier counts proposals due for review in the digest,
unknown action outcomes, an open computer handover and pending vault entries flagged as overdue. Use
different notice text when a standing spending stop is in effect. The notifier starts at the log
head and keeps its pending batch and any active notice in memory, so a restart clears both.

Use recent heartbeats from visible signed-in pages to tell whether the user is present, because a
background stream can stay connected after the user leaves. When the user is present, the notifier
can delay a new notice and still replace a notice silently. A live call delays ordinary notices.
During quiet hours, delay notices that alert the user unless an unknown action outcome or a spending
stop triggered the batch. Use the same push sender for incoming call notices, with a separate
notification tag and a link to the call. See [Calls](./calls.md) for ringing and call state.

The push sender signs and encrypts the notice. Keep the payload to short status text, a link and an
alert flag because the browser can show it outside the signed-in app. Send through the checked
outbound proxy because the endpoint comes from the browser. If the push service reports that a
subscription is gone, delete it by endpoint and registration version so a late response cannot
remove a newer registration. Before a retry, reread subscriptions and check what still needs
attention. The service worker replaces ordinary notices under one tag. When the user taps an
ordinary notice, the browser opens the proposals page and reads details from nixie. See
[Outbound requests](../connectors/outbound-requests.md) for address checks.
