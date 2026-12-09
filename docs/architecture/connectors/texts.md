# Texts

The assistant sends and receives texts on a number assigned to the nixie deployment. With the Twilio
adapter, nixie polls the message list using outbound requests. Nixie stores the texts it takes from
a poll independently of wake delivery. Nixie can check Twilio for evidence and leaves unresolved
sends for the user to decide.

```mermaid
flowchart LR
    Provider[Twilio] -->|poll| Phone[Phone]
    Phone -->|store| Inbox[Received texts]
    Inbox -->|read| Assistant[Assistant]
    Phone -->|offer arrivals| Triggers[Triggers]
    Triggers -->|wake on a ready match| Target[Conversation or task]
    Assistant -->|request a send| Queue[Action queue]
    Queue -->|send or check| Phone
    Phone -->|create or look up a message| Provider
```

A text source supplies arrivals to the trigger core and lets it read the sender and body from the
source's store. A wake rule tells the trigger core which arrivals should wake a target.

[Triggers](../core/triggers.md) owns wake delivery and batching. [Actions](../core/actions.md) owns
interrupted attempts and the user's decision about an unknown outcome.

## The phone

The server wires the phone in `apps/server/src/phone/`. The `phone` section enables the tools, the
send connector and the poller together. The server registers the phone as a text source before
opening the log. With the phone off, the trigger core holds pending text matches for live targets.
The server still installs the phone's projections and registers its erasure handler, so an
interrupted forget can finish with the phone off.

The server validates the phone number and Twilio identifiers at startup, including values read
through settings references. The Twilio adapter in `adapters/phone-twilio/` uses a fetch function
bound to the configured HTTPS origin. For Twilio, the server requires a connector credential and
keeps its secret on the host through [credentials](./credentials.md).

## Received texts

The first successful poll sets a starting point without importing old texts. Keep the provider IDs
at the newest timestamp across page boundaries so the next poll can tell which texts it has seen at
the saved timestamp. Twilio orders pages by sent time, while nixie uses creation time for receipt
when available. A late webhook can put an older text ahead of newer ones, so keep paging until the
sent times put the whole page before the read window or the list ends.

Later polls resume from the saved position and look back up to a day for late listings, bounded by
the first poll's starting point. Keep the text write ahead of arrival delivery. When a poll
reprocesses a stored text, it uses the provider message ID to reuse the short ID. The trigger core
uses the provider ID to deduplicate arrivals and commits the poll position with delivery. A failed
provider read backs off and leaves the poll position in place, so a retry can read the missing
pages. After an outage, texts older than an hour can still enter the inbox, but the poller leaves
them out of wake delivery.

The phone module in `modules/phone/` keeps sender and body in erasable fields, so the inbox can
filter by sender without indexing the sender in clear text. The assistant uses short IDs to open
received texts. Treat sender and body as untrusted in tool results and wakes. Keep those fields out
of list, read and wake setup call records so forgetting the text leaves fewer copies to erase.

## Text wakes

A text arrival must come from a registered source and name that source's own inbox. A phone wake
rule can match a whole sender name or number and a substring of the body, ignoring case. Both
filters must match when supplied. With neither filter, a rule can take any arrival in its time
range. Treat a sender name as a filter because senders can choose the name a text carries.

Rule timing uses the provider's receipt time and its precision, so a rule set within Twilio's
timestamp second can take a text from that second. Wake setup returns recent matches from the inbox
separately, so the assistant can find a text that arrived too early for the rule. Setup rejects
invalid durations, a batching window longer than the expiry, and unknown or finished task targets.
Cancellation refuses a rule ID that the live list would omit. Cancelling a rule still lets already
held matches wake a target that can receive them.

## Forgetting a text

Use the phone's forget operation for a received text, because the original record, pending arrivals
and wakes can hold copies under different keys. The operation hands those keys and the session and
turn input scope of the text's wakes to [forgetting](../core/forgetting.md). The trigger core checks
through the text source inside the write transaction, so a forget that has begun blocks both new
arrivals and wakes from held matches. The assistant's forget defers cleanup until the calling step
ends because session cleanup can abort the turn.

Keep the inbox row when its content is erased. The provider keeps its copy, and the row lets the
poller recognise the same message if Twilio lists it again. The read tool refuses an unknown ID or
unavailable content. The forget tool refuses an unknown ID or a call before the erasure runner is
ready.

## Sent texts

The send tool validates one E.164 destination and a body of 1 to 640 characters, counting a combined
emoji as one character. Invalid input fails before approval. A standing send rule can pin the
destination while leaving the body free. The [tool decision](../policy/decision-point.md) governs
the send before the queue can dispatch it. The connector refuses unreadable queued arguments before
calling Twilio.

A send claim binds one action to one provider message and supplies the short ID returned on success.
An existing claim lets the connector answer a send or a check without contacting Twilio. Keep these
claims separate from the inbox, which holds received texts. A provider acceptance can mean the
message is still queued. After reading the response body, the adapter treats Twilio client errors
other than rate limiting as refusals. Rate limiting, server errors and lost or unreadable acceptance
responses can leave the outcome unknown, as can a failure to write the claim after acceptance.

To settle an unknown outcome, look for an outbound message to the same number with the exact body,
preferring creation time so the lookup includes messages still queued at Twilio. Claim a match when
exactly one candidate is unclaimed, its recorded timestamp is at or after the attempt began, and no
other begun, unsettled phone action with readable arguments has that number and body. Recheck claims
and competing sends in the write transaction so a send that begins during the lookup can prevent a
wrong claim. If the lookup finds nothing or cannot settle the send, the queue asks the user before
retrying.
