# Google

The assistant uses the user's connected Google accounts to read and act in Gmail, Calendar and
Drive. A queued Google action keeps its chosen account even if the user connects another before it
runs. For Gmail sends and Calendar writes that ask Google to send email, nixie checks destinations
and rechecks those it reads from Google. Gmail also has a read-only poll that wakes work when
incoming mail matches a rule.

A connection names one Google account in nixie. A destination is an address that a send can reach. A
reply target is a destination the connector can establish from the message or invitation being
answered. A wake rule names which mail can wake the conversation or a task.

[Connections](./connections.md) owns consent and account status. The
[decision point](../policy/decision-point.md) owns the policy decision, and
[actions](../core/actions.md) owns queued attempts and recovery. [Triggers](../core/triggers.md)
owns wake delivery.

## Account selection and scopes

Find the tools and poll in `modules/google/src`, the Google adapter and its scope probes in
`adapters/connector-google/src`, and the server wiring in `apps/server/src/part`. The server wires
the tools and poll when the config has a Google section. With Google off, the action queue holds
pending Google work so it can resume when the handlers return.

Resolve the connection from a reference or an explicit choice, or infer it when one live connection
is in reach. Gmail message IDs, Calendar event references, Drive file IDs and page tokens carry the
connection's short ID so a follow-up can use the same account. Reject malformed message, event and
file prefixes and conflicting account choices before opening an account. When a task pins
connections, limit account inference to those pins. If the call names one outside the pins, leave
the ID for the decision point to deny and skip reads from that account. Account resolution can
return a choice of connections, a reconnect link or an unavailable result for a forgotten account.
Queued handlers open the resolved connection again, so forgetting it before the attempt opens it
stops the attempt.

A scope is a permission Google grants to a connection. Gmail tools require `gmail.modify`. Calendar
tools require `calendar.events` except calendar listing, which requires
`calendar.calendarlist.readonly`. Drive tools require the full `drive` scope so their reach includes
files the user already has. The adapter tests grants with Google reads and keeps the previous scope
result when a probe is inconclusive. The tool list can hide a tool when every enabled connection
reports a required scope missing. A tool can stay listed for one account while Google denies it on
another.

## Gmail messages and sends

Search and reads run in the turn. Gmail search can drop a hit that vanished between listing and
reading it, but a failed hit read fails the search. Keep message words and attachment content
untrusted even when a result carries IDs and flags the assistant can use. The message reader prefers
nonblank plain text and can fall back to the sandbox reader for HTML. Reads refuse missing messages
and out-of-range parts of supported text. An attachment read checks that the named message holds the
part, enforces the size limit and reserves room before returning an image. Unsupported formats
return without content.

Label changes, drafting and sending run on the action queue. A label change applies to whole threads
of one account. It creates missing labels to add and ignores missing labels to remove, so an
interrupted batch can repeat changes already made. Drafting writes a message to Gmail without
delivering it. A new send passes To, Cc and Bcc to policy. When drafting, sending new mail or
replying, check the thread and size of named files and read them before writing to Gmail.

A reply derives its recipients from live headers and refuses an empty recipient list. Reply-To can
supply a destination. The From address qualifies as a reply target when it receives the reply,
belongs to someone other than the connected account and the message is outside Spam and Trash.
Before sending, compare both the recipients and reply targets with what policy checked, so a change
such as a move to Spam can stop an approved reply. When sending a stored draft, bind the raw message
digest to the call. Preparation checks the digest before showing the card and requires recipients.
The attempt rechecks both the recipient set and the digest so a changed draft needs a fresh
decision.

The action supplies the outgoing Message-ID so a check can find the mail after an uncertain send.
Search by Message-ID and fall back to inspecting recent Sent mail, where Gmail can preserve the
original ID in another header. If both checks report no match, bring the action to the user.
Deletion of a sent draft is best-effort, so the draft can remain after delivery.

## Calendar invitations

Calendar lists events for one calendar in an explicit time range. Keep the calendar in a
secondary-calendar event reference so a read or write reaches the calendar that supplied the event.
Calendar text remains untrusted. Event writes accept a date for an all-day event or a time with an
offset. To prepare a change, provide a field or guest update, and pass start and end together.

Keep changes that email guests separate from those that ask Google to email nobody. Guest creation
removes the connected account from the guest list and refuses an empty result. Require the connected
account to organize the event before writing a change or cancellation. Require ownership before
relying on an organizer's `self` flag for a secondary calendar. Write access alone gives too little
evidence. Refuse to write a quiet change or cancellation when the read shows guests. For a guest
change or cancellation, require a guest on the current or proposed list and count guests from the
event read and any added guests as destinations.

The queued change or cancellation reads the event again. Guest variants compare the current
destinations with the checked set and send Google's event version in `If-Match`, so a guest who
joins between the read and the write cannot receive an unchecked update. If Google rejects that
version, reread the guest list to distinguish changed destinations from a change the action can
retry. An invitation response requires the account's attendee entry and an organizer. It treats the
organizer as both destination and reply target, checks the organizer again and uses the same version
precondition. Preserve the other attendees when patching the account's response, including when
Google returned only part of the attendee list. A queued cancellation can count a missing or already
cancelled event as done. For uncertain writes Calendar can look for the creation ID, private action
markers, cancellation state or the account's response, depending on the write. A negative check for
a write that emails people goes to the user.

## Drive files

Drive search requires a query or folder, excludes trash and searches across drives the account can
access. Escape caller text in the Google query so it cannot widen the search. Drive exports Docs as
Markdown, the first tab of Sheets as CSV, and Slides as plain text. Supported text files and images
come from stored bytes. Check the size of downloaded content and compare Google's file version
before and after downloading it. Later text parts must match the version supplied by the assistant
or cached for the session.

Create uploads a Doc or text file to the root of My Drive without setting sharing. Change replaces
the entire contents and can rename the file. Preparation and the attempt refuse shared or trashed
files, files in shared drives, and types other than Docs and text before replacing content. Recheck
just before upload to catch a share during the attempt. The upload lacks a version precondition, so
a share after that read can expose the replacement. If the upload response shows sharing, report the
possible exposure. When keeping the action marker, store it with the upload so recovery can find the
write.

## Gmail poll and wake rules

```mermaid
flowchart LR
    Gmail -->|History and message metadata| Poll[Gmail poll]
    Poll -->|Arrivals and cursor| Delivery[Trigger delivery]
    Rules[Wake rules] --> Delivery
    Delivery -->|Matching mail| Target[Conversation or task]
```

The poll reads accounts with the Gmail scope and skips those that are disconnected or need consent.
A first poll records the current history ID without delivering old mail. Advance from Gmail history
after reading all its pages of added messages. When Gmail has dropped the old history, take the
replacement history ID before listing recent mail with an overlap, so a message arriving during the
list can appear in the list or in history later.

A failed delivery transaction leaves the account's cursor in place. The poll backs off by account
and honors a longer retry time from Gmail. The poll skips sent mail, drafts, spam, trash and
messages that vanish while it reads them. Trigger delivery checks live rules against Gmail's receipt
time and message metadata, so a rule added during a poll can take a message that arrived after the
rule took effect. Commit the cursor with the matches so a failure cannot advance past undelivered
mail. Deduplicate recorded arrivals by connection and message ID. Unmatched mail leaves no arrival
record.

Resolving a wake-rule call requires a pollable account, valid timing and a live target. A new
explicit rule takes effect when the queued write runs and can match sender, subject or thread. The
queued write checks the target again and checks the connection in the write transaction, so it
cannot recreate a rule after forgetting the account. Listing reads the selected mailbox.
Cancellation finds a live rule by ID across the permitted Gmail accounts, keeping rules from other
mail sources out of reach. By default, a new send or reply requests a rule that wakes the sending
task or conversation on mail in the thread. The call can turn the rule off or choose an expiry,
measured from the first send attempt. Reserve automatic reply wake rules for new sends and replies.
If the send succeeds but writing the rule fails, the Sent probe can finish the registration. The
poll replays mail back to the start of a live reply rule it has yet to replay, so a quick reply can
still wake the sender after the poll has passed it. Keep the IDs of replayed live reply rules in the
durable cursor across restarts.
