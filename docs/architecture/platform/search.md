# Search

A search for “heating bill” can find a note that mentions only “winter gas costs”. nixie looks for
the words in the question and, when it can, for items close in meaning. A new note can turn up under
its own words before a search by meaning finds it.

```mermaid
flowchart LR
    Item[Recorded item] --> Words[Word index]
    Item --> Encoder
    Encoder --> Meaning[Index by meaning]
    Words --> Matches[Ranked matches]
    Meaning --> Matches
    Matches --> Feature[Feature opens the matching items]
```

An encoder is a model that represents a passage as a list of numbers called a vector. Passages with
similar meanings have nearby vectors. A word match and a distance between vectors use different
scales, so when nixie combines the two lists it uses each item's position in each list. An item near
the top of both gets credit for both matches.

## What the assistant can find

The same search service can help the assistant find a note or recall a
[memory](../assistant/memory.md). Each feature chooses the words to index from its own records and
which items the caller can see. Search filters out hidden items before limiting the results, so they
can't crowd visible items off the page.

A match identifies an item. The feature still has to open it under its own reading rules. Searching
one collection gives the assistant no access to another.

## Why results can change

A word enters the index when the server commits the change. A background worker makes the vector
later, even while nixie is paused. If the user forgets the item in the meantime, the worker discards
the late result. A [forget](event-log.md#erasing) removes that item's entry from both indexes.
Another item that contains the same words can still match.

Both indexes live in memory. On restart the server rebuilds the word index from the
[event log](event-log.md). Making every vector again would take much longer, so the server keeps an
[encrypted copy](event-log.md#derived-attachments) with each source event. Switching encoders
requires new vectors because distances between the two models' results have no shared meaning.

The server can start and answer searches while the encoder loads. When only word matches are
available, the results say so. If the encoder fails to load, the server keeps trying and reports the
failure without quoting the user's text.
