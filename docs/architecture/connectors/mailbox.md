# The assistant's mailbox

The assistant receives and sends mail under one address set by the deployment. nixie stores incoming
mail locally, so the assistant can look up mail that never woke a turn. Incoming mail can wake the
conversation or a task through a matching wake rule. A send goes through the action queue, which can
check the mail host when nixie loses the result.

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

A wake rule names the mail to watch for and the conversation or task to wake. A reply rule is a wake
rule a send can set for its mail thread. The assistant names messages and mail threads by their
local short IDs.

[Triggers](../core/triggers.md) covers how wakes are delivered and grouped.
[Actions](../core/actions.md) covers how the queue settles an unknown outcome. [Google](./google.md)
covers the user's connected Gmail accounts.

## Mail host

The server connects the mailbox module in `modules/mail` to the Fastmail adapter in
`adapters/mailhost-fastmail`. Find that wiring in `apps/server/src/mail`. If the deployment omits
`mail`, the server exposes neither tools nor a poller for the mailbox, and triggers refuse arrivals
for it. The local mailbox index still belongs to the log. See
[feature switches](../platform/feature-switches.md).

A regular build with mail enabled requires Fastmail. A test build can use a local host that keeps
its state across restarts. The server refuses to configure Fastmail without a credential or with a
session URL outside the allowed Fastmail origins. Keep the fetcher's origin check on the URLs that
session discovery returns for mail calls and blob transfers. See [credentials](./credentials.md).

## Arrivals

Without a saved cursor, the poller starts at the host's current position. The cursor is the saved
position for the next poll. If Fastmail cannot resume from it, scan the inbox in batches. Save
pending message IDs and use the last message on the page as the next page's starting point, since
short pages and removals make numeric offsets unreliable. If that message disappears, restart the
scan and reuse messages already stored. Consider updates as well as new messages so moving mail from
junk to the inbox can bring it in. If the host can hint that mail has arrived, use hints to shorten
the normal wait and preserve the retry delay after failure.

Filter the Fastmail inbox for the configured address because several sending identities can share
it. Use the `X-Delivered-To` header when present, including for blind copies. Without it, accept
mail that names the address in To or Cc, and mail that names none of the account's identities there,
such as a mailing list message. For a message whose reported size exceeds the download limit,
Fastmail's adapter supplies a stand-in with the sender, subject and Message-ID when available, so
the poller can still store an arrival and continue.

Write the local copy before handing off the arrival. Triggers commit the cursor with their handling
of the batch, so a crash before that commit can replay mail already stored. Reuse the local copy by
host ID. Use the message's reply headers for threading. Join the thread of the newest stored match,
or start a thread if none matches.

## Wake rules

A mailbox rule can match a sender address or domain, subject text, or a mail thread. The From header
is a claim, so treat the sender and subject in a wake as outside content. Match against the host's
receipt time while the rule has not ended, so delayed polling can wake a target for mail received
before expiry. When the assistant sets a rule, return recent matching mail separately so it can find
messages that arrived before the rule. An explicit rule defaults to the caller and can name the
conversation or a live task. Refuse a missing or ended task, invalid timing, or cancellation of a
rule that is no longer live.

## Local copies

Keep the mailbox index and local read state derived from mail records. List only mail with readable
erasable fields, and search those fields, including HTML source. `mail.read` opens an incoming or
sent message by ID and refuses missing or forgotten mail. Mark unread mail as read after you obtain
body text and register links, so an HTML-only message stays unread if extraction fails. See
[the event log](../core/event-log.md) and [forgetting](../core/forgetting.md).

Extract HTML in the fetch sandbox without contacting the sender's site. If extraction fails, use the
plain part when present. Wrap incoming text as untrusted and use session link IDs to open tagged
links through web fetch. Keep attachment details even when the storage limit cuts off the bytes, so
the assistant can distinguish a listed attachment from one it can save. `mail.save_attachment`
refuses an unknown attachment or unavailable bytes and saves readable bytes as an untrusted file in
the calling task or conversation. See [outbound requests](./outbound-requests.md).

## Sends and replies

Resolve recipients before policy checks the call. `mail.reply` keeps the original mail thread and
addresses the stored sender or the first recipient of a sent message. Mark a destination as a reply
target for policy only when the incoming message is among the current turn's wake inputs. Refuse a
reply attempt if the original is unavailable, and refuse a send or reply with an address or
Message-ID that cannot go in a header. Validate attachments against the calling task or conversation
before queueing and read their bytes again when the action runs. See
[the decision point](../policy/decision-point.md).

Derive the outgoing Message-ID from the action ID and the mailbox domain so a retry can find the
original submission. Check for the exact header ID. A submitted Fastmail draft counts as sent even
when filing in Sent fails. An import without a submission leaves a draft the next attempt can reuse.
Keep that distinction to avoid sending twice. Once the host confirms a send, nixie can record it
even if the original message or attachment bytes are gone.

Use the same host lock for polling, sending and checking a send. Commit any reply rule with the sent
record so both are visible when the poller threads a fast reply. A reply rule targets the caller and
matches the sent mail's thread. After an unknown outcome, keep the same attempt time for reply
expiry when retrying. A call can override the default expiry or turn the rule off. If sending throws
after the host accepts the mail, try to recover the sent record and rule while still holding the
lock. The action queue can check again if that lookup fails.
