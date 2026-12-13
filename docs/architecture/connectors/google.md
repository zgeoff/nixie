# Google

The assistant uses the user's connected Google accounts to read and act in Gmail, Calendar and
Drive. When a queued action runs, nixie uses the chosen account, even if the user connects another
account in the meantime. For Gmail sends and Calendar writes that ask Google to send email, nixie
checks destinations and rechecks those it reads from Google. Gmail also has a read-only poll that
wakes work when incoming mail matches a rule.

Each connection corresponds to one Google account. A destination is an address that can receive an
email. A reply is a send like any other, so
[the user's rules decide its recipients](../policy/decision-point.md#destinations). Use a wake rule
to choose which mail can wake the conversation or a task.

First check which account nixie uses and which scopes the tool or poll needs. For a tool change,
trace the call through any queued attempt. For a poll change, follow incoming mail from the Gmail
read through trigger delivery.

Read about consent and account status in [Connections](./connections.md), policy decisions in
[Decision point](../policy/decision-point.md), queued attempts and recovery in
[Actions](../core/actions.md), and wake delivery in [Triggers](../core/triggers.md).

## Account selection and scopes

The server registers the tools and poll when the config has a Google section. With Google off, the
queue holds pending Google work until the handlers return.

Resolve the connection from a reference or an explicit choice, or infer it when only one eligible
connection is live. Gmail message IDs, Calendar event references, Drive file IDs and page tokens
carry the connection's short ID so a follow-up can use the same account. Reject malformed message,
event and file prefixes and conflicting account choices before opening an account. When a task pins
connections, limit account inference to those pins. If the caller chooses a connection outside the
pins, pass the ID to the decision point for denial and skip reads from that account. When resolving
the account, return the available choices, a reconnect link or an unavailable result for a forgotten
account, as appropriate. Open the resolved connection again when the queued attempt starts, so the
attempt stops if the user has forgotten the account.

Gmail tools require the `gmail.modify` scope. Calendar tools require `calendar.events`. Listing
calendars requires `calendar.calendarlist.readonly`. Drive tools require the full `drive` scope to
reach the user's existing files. The adapter tests grants with Google reads and keeps the previous
scope result when a probe is inconclusive. The tool list can hide a tool when every enabled
connection reports a required scope missing. A tool can stay listed for one account while Google
denies it on another.

## Gmail messages and sends

Search and reads run in the turn. Skip messages that disappear between listing and reading them.
Fail the search if a read fails for another reason. Keep message text and attachment content
untrusted even when a result carries IDs and flags the assistant can use. The message reader prefers
nonblank plain text and can fall back to the sandbox reader for HTML. Reject reads of missing
messages or out-of-range parts of supported text. When reading an attachment, check that the part
belongs to the named message and enforce the size limit. Reserve room before returning an image.
Unsupported formats return without content.

Label changes, drafting and sending run on the action queue. Apply label changes to whole threads in
one account. Create missing labels when adding them and skip missing labels when removing them, so
you can safely retry an interrupted batch. Save drafts in Gmail without delivering them. For new
mail, pass To, Cc and Bcc to the policy check. When drafting, sending new mail or replying, check
the thread and size of named files and read them before writing to Gmail.

For replies, derive recipients from live headers and reject an empty list. Use Reply-To as a
possible destination. Before sending, compare the recipients with what policy checked, so a change
to the message's headers can stop an approved reply. When sending a stored draft, bind the raw
message digest to the call. Check the digest and require recipients before showing the card. Recheck
both the recipient set and the digest during the attempt so a changed draft needs a fresh decision.

Set the outgoing Message-ID so you can find the mail after an uncertain send. Search by Message-ID
and fall back to checking recent Sent mail. Gmail can preserve the original ID in another header. If
both checks report no match, bring the action to the user. The draft can remain after delivery if
Gmail fails to delete it.

## Calendar invitations

Calendar lists events for one calendar in an explicit time range. Keep the calendar in a
secondary-calendar event reference so a read or write reaches the calendar that supplied the event.
Calendar text remains untrusted. Event writes accept a date for an all-day event or a time with an
offset. When preparing a change, include a field or guest update. Pass start and end together.

Keep changes that email guests separate from those that ask Google to email nobody. When creating an
event with guests, remove the connected account from the guest list and reject an empty list.
Require the connected account to organize the event before writing a change or cancellation. Check
that the connected account owns the secondary calendar before relying on the organizer's `self`
flag. If the event has guests, refuse changes or cancellations that suppress email. For a guest
change or cancellation, require a guest on the current or proposed list and count guests from the
event read and any added guests as destinations.

Read the event again when the queued change or cancellation runs. When emailing guests, compare the
current destinations with the checked set and send Google's event version in `If-Match`, so a guest
who joins between the read and the write cannot receive an unchecked update. If Google rejects that
version, reread the guest list to see whether the destinations changed or the action can retry.

To respond to an invitation, require the account's attendee entry and an organizer. Treat the
organizer as the destination, check the organizer again and use the same version precondition.
Preserve the other attendees when patching the account's response, including when Google returned
only part of the attendee list. When running a queued cancellation, you can treat a missing or
cancelled event as done. After an uncertain write, look for the creation ID, private action markers,
cancellation state or the account's response, depending on the write. If the check finds no match
for a write that emails people, bring the action to the user.

## Drive files

Drive search requires a query or folder, excludes trash and searches across drives the account can
access. Escape caller text in the Google query so it cannot widen the search. Drive exports Docs as
Markdown, the first tab of Sheets as CSV, and Slides as plain text. Read supported text files and
images from their stored bytes. Check the size of downloaded content and compare Google's file
version before and after downloading it. When reading later text parts, require the version the
assistant supplied or the one cached for the session.

When creating a Doc or text file, upload it to the root of My Drive without setting sharing. When
changing a file, replace its entire contents and rename it if requested. During preparation and
again during the attempt, refuse to replace shared or trashed files, files in shared drives, and
files other than Docs or text. Recheck just before upload to catch a share during the attempt. The
upload lacks a version precondition, so a share after that read can expose the replacement. If the
upload response shows sharing, report the possible exposure. Store any action marker with the upload
so recovery can find the write.

Use `drive.trash` to move one private file the connected account owns in My Drive to trash. Apply
the user's rules for the `delete` effect. Under the starter rules, ask for approval. Show the file
name, account, file ID, type and version on the card. Google
[permanently deletes files left in trash](https://developers.google.com/workspace/drive/api/guides/delete).

Check ownership, sharing and permission to trash the file when preparing the call and again before
moving the file. Follow the parent folders to the connected account's My Drive root. Refuse folders,
shared files, files in shared drives and files with incomplete metadata. Keep the card with the call
even when the user's rules allow the move without approval. Stop if the version or any other detail
on the card changed. Check each parent before the final file read. Someone can still move a folder
after its check or edit or share the file after its check, before Drive applies the update. If the
outcome is uncertain, ask the user to check whether the file moved to trash before trying again.

## Gmail poll and wake rules

```mermaid
flowchart LR
    Gmail -->|History and message metadata| Poll[Gmail poll]
    Poll -->|Arrivals and cursor| Delivery[Trigger delivery]
    Rules[Wake rules] --> Delivery
    Delivery -->|Matching mail| Target[Conversation or task]
```

The poll reads accounts with the Gmail scope and skips those that are disconnected or need consent.
On the first poll, record the current history ID without delivering old mail. Read every page of
added messages before advancing the history cursor. If Gmail has dropped the old history, get the
replacement history ID before listing recent mail with an overlap, so a message that arrives during
the listing can appear there or in a later history read.

Leave the account's cursor in place if the delivery transaction fails. The poll backs off by account
and honors a longer retry time from Gmail. The poll skips sent mail, drafts, spam, trash and
messages that vanish while it reads them. Trigger delivery checks live rules against Gmail's receipt
time and message metadata, so a rule added during a poll can match mail that arrives after the rule
takes effect. Commit the cursor with the matches so a failure cannot advance past undelivered mail.
Deduplicate recorded arrivals by connection and message ID. Unmatched mail leaves no arrival record.

When resolving a wake-rule call, require an account the poll can read, valid timing and a live
target. A rule can match sender, subject or thread and takes effect when the queued write runs.
Check the target again when the write runs. Check the connection in the write transaction so the
write cannot recreate a rule after the user forgets the account. List rules for the selected
mailbox. To cancel a rule, find it by ID among live rules for the permitted Gmail accounts only.

When sending new mail or replying, request a rule by default that wakes the sending task or
conversation when mail arrives in the thread. The caller can disable the rule or set an expiry
measured from the first send attempt. Reserve automatic reply wake rules for new sends and replies.
If the send succeeds but writing the rule fails, the Sent probe can finish the registration. For
each live reply rule, replay mail once from the time the rule took effect, so replies the poll has
passed can still wake the sender. Keep the IDs of replayed live reply rules in the durable cursor
across restarts.
