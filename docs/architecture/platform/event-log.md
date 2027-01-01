# The event log

When the user edits a note, the server records what changed as a new event. The log is the ordered
history of these events. It lets the server reconstruct the notebook as it stands today. If the user
forgets the note, its versions disappear, but the user can still read a conversation that quoted it.

```mermaid
flowchart LR
    Change[Change] --> Event[Event]
    Event --> Envelope[Envelope with subject]
    Event --> Payload[Sealed payload]
    Envelope --> View[Projection]
    Payload -->|Authorised read| Reader[Reader]
    Forget[Forget] -->|Select by subject| Envelope
    Forget -->|Remove key and content| Payload
    Forget -->|Update view| View
```

The note is the subject of the events that create and edit it. A projection is a view built from
those events, such as a list of notes and their current versions. [Storage](storage.md) explains how
the server saves several changes together. [Files](files.md) can live outside the database.

## What an event holds

An event has an envelope and a payload. The envelope records who did what, when and to which
subject. The payload holds the protected content, such as the words of a note. The order of events
in the log settles which change came first, even when two clocks disagree. The envelope survives
erasure, so a title, a filename or a string derived from the user's words belongs in the protected
payload. Even an ID from an outside service can contain an address.

The server records the event, its key, its subject and the changes to stored views together.
Otherwise an edit could appear to succeed and then disappear when the server rebuilt the notebook
from the log.

The assistant uses short IDs in tool calls and in [scripts](../assistant/scripts.md). The server
turns them into stored IDs before an operation runs, and turns the IDs in the result back. It does
this for each call a script makes, separately from the tool call that started the script.

The typed client doesn't translate IDs. It passes operation inputs through unchanged, so when an
operation takes a stored ID, the caller has to supply one from the corresponding list or read
result. For example, `conversation.read-thread` takes a `threadID` from `conversation.list`.

## Erasing

The user [forgets one item at a time](../../decisions/0072-forget-is-narrow.md). The server
identifies the item's events by subject, so it can find every version without reading the words. It
removes their keys and protected contents, including the item's [private files](files.md) and
[search entries](search.md). A view can keep enough information to recognise the item without
keeping its words. For example, the [mailbox](../connections/mail.md) keeps the mail service's ID so
a later check for new mail can't bring back a forgotten message.

Other records keep their contents. If the assistant has read the note, a tool result or a
[saved request](../assistant/request-copies.md) can still contain the words. An
[action](../policy/actions.md) that used the note keeps its input, result and approval card. A
[send](../policy/sends.md) already queued by that action can still deliver those words.

Forgetting an action itself withdraws its pending questions and abandons its pending sends. If you
leave a feature out of your installation, add it back before forgetting its records. Otherwise nixie
could lose the account it needs to revoke a sign-in or leave a schedule running.

The server can also remove content for other reasons. When an old action result expires, the server
also removes the send outcome and records marked as quoting that result. A
[web page](../connections/web-pages.md) can lose its text to make room for newer pages while keeping
its short ID. If the user later forgets the item, the log records that as the reason for erasure.

Forgetting a [rule](../policy/rules.md) can remove a prohibition, so nixie treats it as an action
that can widen access. Other things, such as sessions, have their own way to end them.

## Projections

A live projection can see a message arrive and later disappear. A rebuild sees the erased envelope
at the message's original position, before it sees anything that followed. Both paths have to
produce the same view. The server has to know which message disappeared from the envelope alone.
Neither the missing text nor the date of the rebuild can decide which messages remain.

An upgrade can change how the server interprets old events without changing the database layout. The
server tracks which version of a projection produced each view. It can rebuild an older view from
the log, but won't let older software take over a newer view.

If the server can't remove an erased event from a saved view, it tries to rebuild the view. It marks
any gaps for another attempt. Even a feature left out of the current installation can catch up when
it returns.

For a view kept only in memory, such as the word index, the server has another option. If the update
fails during a forget, it clears the view and leaves it empty until restart. A search can miss a
match in the meantime, but it won't find the erased text in a stale index. If the store itself
fails, the forget can still fail.

## Event migrations

What happened never changes, but the way an event stores it can. Say a release starts to store a
message's time under another name. An event migration in that release rewrites each old event to the
new shape when the server starts, so the rest of the code reads one shape. The migration changes the
event's clear fields and its payload, and leaves the user's words, the envelope's other fields and
the attachments alone.

The server seals the rewritten payload under the event's own key, so forgetting the event later
still destroys its words. A forgotten event stays forgotten, and only its clear fields change.

Each feature migrates only its own events. The server records completed migrations so each one runs
once. That includes migrations still needed after a restore from a compatible backup. Startup
refuses an incompatible store before it writes. Events of a feature that is left out stay as they
are until the feature returns.
[Store schema decision](../../decisions/0087-start-from-current-schemas.md).

The server then rebuilds every view of a rewritten kind from the whole log, in the same transaction.
If it can't read an event, it refuses to start, names the event and keeps none of the changes.
Skipping the event would leave the old shape behind, where no code can read it.

## What the root key protects

The root key protects the keys that open payloads and attachments. The server can find the records
for one page by their IDs and dates before opening their contents. That lets it show a page of
recent notes without having to decrypt the whole notebook.

When a feature needs to recognise the same text twice, it can keep a fingerprint made with a key
specific to that feature. An unkeyed fingerprint would let someone with a copy of the database try
likely values without the root key.

## Derived attachments

A [search vector](search.md) can reveal something about the text that produced it. The log seals
derived bytes under the source event's key and removes them with the event. They can disappear
sooner, so the feature has to be able to make them again. A late calculation can't put them back
once the source is gone.

## Key ring

The server records a check when it creates the store to tell whether the supplied root key belongs
to that store. A failed match at startup stops the server before it can write content under a key
that won't open the rest of the store. Damage to an individual payload is different. The server can
still use the envelope to erase it.

A [restore](backups.md) uses the snapshot's own keys, even over an existing store. This can bring
forgotten content back.

## Imported history

Retained imported events keep their imported origin and sequence numbers. The log can have gaps
between those numbers. An event that arrived erased stays erased through a rebuild. If an import
created a separate copy of an item the user can forget, the user can forget either copy and keep the
other. Some imports included archive entries with no feature owner. The export includes those
entries when present, and the kernel refuses to forget them individually. History kept only in an
older store stays with that store.
[Store schema decision](../../decisions/0087-start-from-current-schemas.md).

## Exporting the log

Only the host can request an [export](../../runbooks/export-the-log.md). The user's rules still
judge the action. The server fixes the last event to include at the start, then reads a page at a
time so work can continue. If the user forgets an item before the server reaches its page, the
export shows its erased record. A later forget can't recall text already written.

A damaged event is one row, and the export goes on past it. When the envelope itself is damaged, the
row holds only the fields nixie could still read.

The server withholds payloads that hold credentials and omits the keys for files and
[request copies](../assistant/request-copies.md). It can remove known secret values from other text,
but short or retired secrets can remain. The export needs the same care as the words themselves.
