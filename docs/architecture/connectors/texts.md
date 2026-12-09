# Texts

The assistant sends and receives texts on a number assigned to the nixie deployment. With the Twilio
adapter, nixie polls the message list using outbound requests. Nixie stores received texts even when
they do not wake a conversation or task. When a send's outcome is unknown, nixie can check Twilio
for a matching message. The user decides what to do if the check cannot settle the send.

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

The trigger core accepts arrivals from a text source and reads the sender and body from that
source's store. The trigger core uses wake rules to decide which arrivals wake a conversation or
task.

For wake delivery and batching, see [Triggers](../core/triggers.md). For interrupted attempts and
how the user decides what to do about an unknown outcome, see [Actions](../core/actions.md).

## The phone

The server uses the `phone` section to enable the tools, the send connector and the poller together.
The server registers the phone as a text source before opening the log. With the phone off, the
trigger core holds pending text matches for live targets. Install the phone's projections and
register its erasure handler even when the phone is off so an interrupted forget can finish.

The server validates the phone number and Twilio identifiers at startup, including values read
through settings references. The Twilio adapter uses a request function bound to the configured
HTTPS origin. To enable Twilio, supply a connector credential. The server keeps the secret on the
host through [credentials](./credentials.md).

## Received texts

The first successful poll sets a starting point without importing old texts. Keep the provider IDs
at the newest timestamp across page boundaries so the next poll can tell which texts it has seen at
the saved timestamp. Twilio orders pages by sent time, while nixie uses creation time for receipt
when available. A late webhook can put an older text ahead of newer ones, so keep paging until every
sent time on the page is before the read window or the list ends.

Later polls resume from the saved position and look back up to a day for late listings, bounded by
the first poll's starting point. Keep the text write ahead of arrival delivery. When a poll
reprocesses a stored text, it uses the provider message ID to reuse the short ID. The trigger core
uses the provider ID to deduplicate arrivals and commits the poll position with delivery. If a
provider read fails, the poller backs off and keeps the saved position so it can read the missing
pages on retry. After an outage, the poller can store texts older than an hour. It offers only texts
up to an hour old for wake delivery.

Keep the sender and body in erasable fields so you can filter by sender without indexing the sender
in clear text. The assistant uses short IDs to open received texts. Treat sender and body as
untrusted in tool results and wakes. Keep those fields out of list, read and wake setup call records
so forgetting the text leaves fewer copies to erase.

## Text wakes

Accept arrivals only from registered sources, each naming its own inbox. A phone wake rule can match
a whole sender name or number and a substring of the body, ignoring case. Both filters must match
when supplied. With neither filter, a rule can take any arrival in its time range. Treat a sender
name as a filter because senders can choose the name a text carries.

Use the provider's receipt time and timestamp precision to match arrivals. With Twilio, a text and a
rule set in the same second can match. Return recent inbox matches separately when setting up a wake
so the assistant can find a text that arrived too early for the rule. Wake setup rejects invalid
durations, a batching window longer than the expiry, and unknown or finished task targets. Accept
cancellation only for rule IDs in the live list. After cancellation, already held matches can wake a
target that can receive them.

## Forgetting a text

Use the phone's forget operation for a received text, because the original record, pending arrivals
and wakes can hold copies under different keys. Pass those keys and the session and turn input scope
of the text's wakes to [forgetting](../core/forgetting.md). Check through the text source inside the
trigger core's write transaction. Once forgetting starts, the trigger core blocks new arrivals and
wakes from held matches. The assistant's forget defers cleanup until the calling step ends because
session cleanup can abort the turn.

Keep the inbox row when its content is erased. The provider keeps its copy, so the poller needs the
row to recognise the message if Twilio lists it again. The read tool refuses an unknown ID or
unavailable content. The forget tool refuses an unknown ID or a call before the erasure runner is
ready.

## Sent texts

The send tool validates one E.164 destination and a body of 1 to 640 characters, counting a combined
emoji as one character. Reject invalid input before approval. A standing send rule can fix the
destination while allowing any valid body. Apply the [tool decision](../policy/decision-point.md)
before the queue dispatches the send. The connector refuses unreadable queued arguments before
calling Twilio.

A send claim binds one action to one provider message and supplies the short ID returned on success.
When a claim already exists, the connector uses it to answer a send or a check without contacting
Twilio. Keep these claims separate from the inbox, which holds received texts. Twilio can accept a
message while it is still queued. After reading the response body, the adapter treats Twilio client
errors other than rate limiting as refusals. Rate limiting, server errors and lost or unreadable
acceptance responses can leave the outcome unknown, as can a failure to write the claim after
acceptance.

To settle an unknown outcome, look for an outbound message to the same number with the exact body,
preferring creation time so the lookup includes messages still queued at Twilio. Claim a match when
exactly one candidate is unclaimed, its recorded timestamp is at or after the attempt began, and no
other begun, unsettled phone action with readable arguments has that number and body. Recheck claims
and competing sends in the write transaction so a send that begins during the lookup can prevent a
wrong claim. If the lookup finds nothing or cannot settle the send, the queue asks the user before
retrying.
