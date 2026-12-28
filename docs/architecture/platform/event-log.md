# The event log

The user can forget a message even when nixie has already used it to answer a question. The server
needs to find the copies without depending on the message still being readable. It keeps the links
between records separate from the words those records contain.

```mermaid
flowchart LR
    Change[Change] --> Event[Event]
    Event --> Envelope[Envelope and links]
    Event --> Payload[Sealed payload]
    Envelope --> View[Projection]
    Payload -->|Authorised read| Reader[Reader]
    Forget[Forget] -->|Follow links| Envelope
    Forget -->|Remove key and content| Payload
    Forget -->|Remove from view| View
```

A subject identifies the thing an event is about, such as a message. A projection turns events into
a view a feature can read. [Storage](storage.md) covers transaction boundaries and the scrub after a
forget. [Files](files.md) can have bytes outside the store.

## What an event holds

The envelope says who did what, when, and to which subject. Its place in the log orders changes even
when two clocks disagree. The envelope survives erasure, so a title, a filename or a string derived
from the user's words belongs in the protected payload. Even an ID from an outside service can
contain an address.

A live append commits the event, its key, its references and the changes to the stored projections
together. A failure during that write invalidates the surrounding write even if the caller catches
the error. Otherwise the server could commit a view of work that never made it into the log.

## Erasing

A copy contains words from another subject. A quote can repeat those words through several layers,
such as a tool result in a model request. The log follows a copy one step and quotes to their end. A
copy of a copy therefore has to name the original if it should disappear with the original. The
trace can cross an event whose payload is gone. It follows the whole subject onward only when all
its events have gone, because a surviving event might be the source.

An [action](../policy/actions.md) that wrote the forgotten item loses its record because the input
can hold the words. An action that opened the item loses its result, its card and the outcome of its
send, but keeps its input. Reading a feature's own table creates no record of opening a payload.
Keeping text there would defeat the trace.

Expiry removes an old result, its quotes and the outcome of its send. Dropping words to make room,
as with a [web page](../connections/web-pages.md), leaves the item and its short ID in place.
Neither counts as a user forget. A later forget can still follow the links and change the reason for
the erasure.

Forgetting a rule can remove a prohibition, so the rules feature marks that act as widening access.
Some subjects, such as sessions, have a separate way to end them. The kernel knows those
restrictions through the installed feature's declarations.

## Projections

A live projection can see a message arrive and later disappear. A rebuild sees the erased envelope
at the message's original position, before it sees anything that followed. Both paths have to
produce the same rows. The projection can rely on the envelope and its own earlier rows, never on
having seen the missing text, the current time or a fresh random value.

Changing the interpretation of old events can require a rebuild even when the table shape stays the
same. The server compares projection versions on startup and refuses to step back to an older one. A
migration changes the tables. It doesn't rewrite the history the next rebuild will read. The readers
of a kind of event therefore share a parser that understands the shapes in retained stores.

If a feature can't remove an erased event from a table, the log tries to rebuild that projection and
flags incomplete views for another rebuild. A missing feature can catch up when it returns. An
in-memory view sees changes only after commit. If it fails while forgetting, the server clears it
and stops feeding it until restart. A store failure can still prevent the forget itself.

## What the root key protects

The root key protects the keys that open payloads and attachments. A stored projection can keep
structural facts and references. When the user opens a page, the server can select its rows first
and open just those payloads together. Opening each separately costs another set of round trips to
the database worker.

When a feature needs to recognise the same text twice, it can keep a fingerprint made with a key
specific to that feature. An ordinary digest would let someone with a copy of the database try
likely values without the root key.

## Derived attachments

A [search vector](search.md) can reveal something about the text that produced it. The log seals
derived bytes under the source event's key and removes them with the event. They can disappear
sooner, so the feature has to be able to make them again. A late calculation can't put them back
once the source is gone.

## Key ring

The server binds the store to its key ring at creation. A failed match at startup stops the server
before it can write content under a key that won't open the rest of the store. Damage to an
individual payload is different. The server can still use the envelope to erase it. Damage to the
links can leave quotes it can't find.

A [restore](backups.md) can pair older data with newer keys. Before rebuilding the views, the server
marks events whose keys have gone as forgotten. Restoring an old set of keys alongside the old data
can bring forgotten content back.

## Imported history

Imported events can have gaps in their sequence numbers. An event that arrived erased stays erased
through a rebuild. When the user forgets an imported copy, the kernel follows its links back to the
original records and leaves sibling copies alone. Forgetting the original reaches all its imported
copies.

## Exporting the log

Only the host can request an [export](../../runbooks/export-the-log.md). The user's rules still
judge the action. The server fixes the last event to include at the start, then reads a page at a
time so work can continue. A forget before the server reads a page reaches the export. A later
forget can't recall text already written.

A damaged event is one row, and the export goes on past it. When the envelope itself is damaged, the
row holds only the fields nixie could still read.

The server withholds payloads that hold credentials and omits the keys for files and
[request copies](../assistant/request-copies.md). It can remove known secret values from other text,
but short or retired secrets can remain. The export needs the same care as the words themselves.
