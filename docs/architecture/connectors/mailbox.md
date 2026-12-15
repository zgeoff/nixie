# The assistant's mailbox

The assistant receives and sends mail under one address set by the deployment. nixie stores incoming
mail locally, so the assistant can look up mail that never woke a turn. A matching rule can wake the
conversation or a task when mail arrives. Send outgoing mail through the action queue so the queue
can check with the mail host when nixie loses the result.

```mermaid
flowchart LR
    host[Mail host] --> poller[Poller]
    poller --> mailbox[Local mailbox]
    poller -->|Arrival and cursor| triggers[Triggers]
    triggers -->|Wake| assistant[Assistant]
    mailbox --> assistant
    assistant --> queue[Action queue]
    queue --> sender[Mail sender]
    sender --> host
    sender -->|Sent record| mailbox
    sender -->|Reply rule| triggers
```

When you set a wake rule, specify which mail to watch for and which conversation or task to wake.
When sending mail, you can set a reply rule to watch for mail in that thread. The assistant refers
to messages and mail threads by their local short IDs.

Before you change the mailbox or its wake rules, trace the affected path in the diagram with the
code open. Check each handoff against the rules below.

See [triggers](../core/triggers.md) for wake delivery and grouping, [actions](../core/actions.md)
for how the queue settles an unknown outcome, and [Google](./google.md) for the user's connected
Gmail accounts.

## Mail host

The server connects the mailbox to the Fastmail adapter. If the deployment omits `mail`, the server
disables the mailbox tools and poller, and triggers refuse mailbox arrivals. Keep the local mailbox
index in the log even when mail is disabled. See
[feature switches](../platform/feature-switches.md).

A regular build with mail enabled requires Fastmail. A test build can use a local host that keeps
its state across restarts. The server refuses to configure Fastmail without a credential or with a
session URL outside the allowed Fastmail origins. Keep the fetcher's origin check on the URLs that
session discovery returns for mail calls and blob transfers. See [credentials](./credentials.md).

## Arrivals

Without a saved position (cursor), start at the host's current position. If Fastmail cannot resume
from the saved cursor, scan the inbox in batches. Save pending message IDs and use the last message
on the page as the next page's starting point, since short pages and removals make numeric offsets
unreliable. If that message disappears, restart the scan and reuse messages already stored. Check
both updated and new messages so the poller picks up mail moved from junk to the inbox. If the host
signals a mail arrival, shorten the normal wait. Keep the retry delay after a failure.

Filter the Fastmail inbox for the configured address because several sending identities can share
it. Use the `X-Delivered-To` header when present, including for blind copies. Without the header,
accept mail with the configured address in To or Cc. Also accept mail with none of the account's
identities in either field, as with mailing list mail. When the reported size exceeds the download
limit, the Fastmail adapter returns a message with the available sender, subject and Message-ID. The
poller can then store the arrival and continue.

Write the local copy before handing off the arrival. Triggers commit the cursor with the batch's
results. Reuse the local copy by host ID because a crash before that commit can replay an arrival
already stored. Use the message's reply headers for threading. Join the thread of the newest stored
match, or start a thread if none matches.

## Wake rules

The assistant can use `@owner` in a sender list to match the current addresses of the user's
connected accounts. If the user turns off access to an account, nixie keeps matching its address
until the user forgets the account. Check these addresses for both new arrivals and recent mail.

A mailbox rule can match a sender address or domain, subject text, or a mail thread. The From header
is a claim, so treat the sender and subject in a wake as outside content. For rules that have not
ended, match mail the host received on or after the rule's start and before any expiry, even if the
poll runs after expiry. When the assistant sets a rule, return recent matches separately so the
assistant can find messages that arrived before the rule. Use the caller as the default target for
an explicit rule. The caller can also specify the conversation or a live task. Reject missing or
ended tasks and invalid timing. Refuse cancellation once a rule is no longer live.

## Local copies

Keep the mailbox index and local read state derived from mail records. List only mail with readable
erasable fields, and search those fields, including HTML source. `mail.read` opens an incoming or
sent message by ID and refuses missing or forgotten mail. It returns the body in parts of the web
fetch text size, as `gmail.read` does: the `part` input picks one, and the result gives `part` and
`parts`. It lists the first 50 addresses of `to` and of `cc`, with `toTotal` and `ccTotal`, and the
first 50 attachments, with `attachmentsTotal`; `mail.save_attachment` takes the number of any
attachment. See [the event log](../core/event-log.md) and [forgetting](../core/forgetting.md).

Extract HTML in the fetch sandbox without contacting the sender's site. If extraction fails, use the
plain-text part when present. If extraction fails on an HTML-only message, keep the message's read
state. Mark mail as read only after obtaining body text, registering links and finding the part that
the call asks for. Wrap incoming text as untrusted and use session link IDs to open tagged links
through web fetch. Keep attachment details even when the storage limit cuts off the bytes, so the
assistant can tell which attachments exist and which it can save. `mail.save_attachment` saves
readable bytes as an untrusted file in the calling task or conversation. It refuses unknown
attachments and attachments whose bytes are unavailable. See
[outbound requests](./outbound-requests.md).

## Sends and replies

Resolve recipients before policy checks the call. `mail.reply` keeps the original mail thread. It
addresses the stored sender for incoming mail or the first recipient for sent mail. That address is
the call's destination, and policy checks it as it checks the destination of
[any send](../policy/decision-point.md#destinations). Refuse a reply attempt if the original is
unavailable, and refuse a send or reply with an address or Message-ID that cannot go in a header.
Validate attachments against the calling task or conversation before queueing and read their bytes
again when the action runs. See [the decision point](../policy/decision-point.md).

Derive the outgoing Message-ID from the action ID and the mailbox domain. After a send or reply with
an unknown outcome, check for that exact Message-ID. If the host finds no match, ask the user before
retrying. The recipient may already have the message.

To avoid sending twice, treat a submitted Fastmail draft as sent even when filing in Sent fails. If
Fastmail imported the draft without submitting it, reuse the draft on the next attempt. Once the
host confirms a send, nixie can record it even if the original message or attachment bytes are gone.

Use the same host lock for polling, sending and checking a send. Commit any reply rule with the sent
record so both are visible when the poller threads a fast reply. A reply rule targets the caller and
matches the sent mail's thread. After an unknown outcome, keep the same attempt time for reply
expiry when retrying. The caller can override the default expiry or turn the rule off. If sending
throws after the host accepts the mail, try to recover the sent record and rule while still holding
the lock. If that recovery fails, the action queue can check again.
