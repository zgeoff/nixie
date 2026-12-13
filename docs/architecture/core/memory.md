# Memory

nixie keeps facts and notes that the assistant can use across sessions. A memory write applies under
the user's rules, like any other action, and shows the user a notice with an undo. The user can
retire an item to take it out of recall or forget it to destroy the stored content.

A memory item is a saved statement. Its provenance records who wrote it and under what authority.
Each version names the events it cites, so the user can check the statement against where it came
from. An item about the user has the subject `owner`. A shared item records something between the
user and nixie. A self-note records something about nixie in its own voice.

Before changing how nixie saves, recalls or erases memory, trace that operation through the code.
Check when an item enters or leaves recall and which text version the assistant can receive.

Memory rebuilds its views from records in the [event log](event-log.md). For how a session opens and
resumes, see [conversation turns](conversation-turns.md).

## Versions and revisions

Keep the item's short ID stable across edits so the assistant can refer to the same item across
sessions. Recall tracks the text version the assistant received. Bind direct edits to the revision
the caller saw, since a label-only edit advances the revision without changing the text version.

Use an item's labels to show its gist in the index, group it by topic and recall it when a turn
matches its trigger phrases. Keep labels encrypted with the item and group by decrypted topic names
in memory. A stored topic ID or hash would still identify the topic after nixie erased the item's
keys.

When retiring an item, preserve its history for inspection and restoration. Recall treats an item
past its end time as retired before the sweep records the retirement, so a delayed sweep cannot keep
it in the pinned core or normal recall. When undoing a text write, add a version from readable
history. When undoing the first write, retire the item.

## Writing memory

```mermaid
flowchart LR
    A["Assistant calls a memory tool"] --> P["Policy decision"]
    P -->|Denied| R["Refusal"]
    P -->|Ask or no rule| Q["Action proposal"]
    P -->|Allow| S["Read the cited events"]
    S -->|"An event does not open"| E["UNKNOWN_EVENT error"]
    S --> W["Item change and notice"]
    Q -->|Approved| S
```

Memory holds no gate of its own. Every memory tool call goes through the
[decision point](../policy/decision-point.md), which sees the call's arguments, the subject
included. The starter rule `allow-memory-writes` allows the 5 write tools in every context. An ask
rule, or no rule at all, holds the call as an ordinary [action proposal](../policy/approvals.md),
and the approved call runs once.

`memory.remember` takes `eventIDs`, 1 to 20 events, and `memory.edit` takes them optionally. Each
event must open through the same read as `log.read` with a `record`. When one does not, the call
returns the error `UNKNOWN_EVENT` with the IDs that failed, and writes nothing. Code, never an
argument, sets each source from the event's record: its ID, its kind (the user's message, a message
of the assistant, a tool result or a task message), the tool of a tool result and the task of a task
message.

An edit keeps the sources of the version it edits and adds the new ones. An edit that names items in
`mergedItemIDs` also keeps the sources of each one, a forgotten source included, so a merge loses no
citation. Code reads the merged items' sources, and the rules see them as sources of the write. A
photo's message counts as a cited event whether or not the call lists it. A restore keeps the
sources of the version it copies. A write with no cited event, such as a label edit, keeps the
sources it has.

The provenance source is `owner` only when every cited event is the user's message and the step that
writes has read only the user's content. Otherwise it is `untrusted`. Code never refuses a weak
citation. The tool descriptions ask the assistant to cite the events a memory rests on, so the user
can check the memory against its origin later.

Refuse a write whose text or labels contain an invisible format character, with an error that names
the character and its position. Refuse a write that cites an event whose forget has begun. A task
that holds a memory tool only through its self-note grant writes self-notes alone. Refuse a write
for an item whose purge is unfinished, because a value sealed then would sit under a key the purge
is about to delete.

A version stores its sources beside its text. Forgetting a cited event leaves the source in place
and shows it as forgotten. An item's line in a session and in the pinned core names its first 3
sources and counts the rest, and the pinned-core budget counts that same line. The memory view lists
every source. A version written before sources existed keeps the quote it stored, and the views read
both forms.

## Proposals from an older release

An older release held writes for review as memory proposals. nixie keeps their tables so the history
reads as before, and nothing writes a new one. At the upgrade, each proposal still open lapses
through the shared settlement. The settlement note on the proposer's thread holds the fact's text,
so the assistant can read the fact there and write it again. The start-up notice lists each proposal
by its short ID and the kind of change, with no text. The upgrade closes each memory proposal whose
shared row is gone, and logs its ID.

## Memory in a session

Give a session with memory the pinned core, which holds full text, and a budgeted index of unpinned
items. Include short IDs and gists in the index so the assistant can open items as needed, even when
the opening shows only part of a topic. Report changes to the pinned core on resumed turns, since
the opening copy stays in the session. Enforce the pinned budget on edits as well as pins, since a
longer item can put the core over budget without adding a pin.

Retrieve items automatically when their trigger phrases match incoming text. Skip pinned items, text
versions the session already holds and items written in that thread during the session. The
assistant can still fetch those items through explicit recall. Recheck which items the assistant can
receive under the same lock that starts a forget, and record their IDs and text versions without
copying their text into the recall record.

## Notebook pages and checklists

The assistant creates a page with `notebook.write` and a Markdown `body`, or a checklist with
`checklist` and its initial items. Keep each checklist in the note version's erasable body. Give
each item a permanent number in insertion order, starting at 1. Group items under optional section
headings for display only. Hide checked items by default and pass `includeChecked` to
`notebook.read` to see them.

To add, check, uncheck, edit or move items, pass the version you read and a batch of changes to
`notebook.edit_checklist`. Apply all the changes in order as one new version. If any change fails or
the version has moved, write nothing. Use `notebook.edit` for the title, tags, privacy and
retirement date of either kind of note.

A link starts at a note or a numbered checklist item. Use `notebook.link` and `notebook.unlink` from
the same source to add and remove it. When the target is a memory item, callers with `notebook.read`
can see up to 25 linked notes and item numbers in `memory.recall`. Keep their titles out of the tool
record so forgetting the note leaves no copy there.

Set `retireAt` when writing or editing a note. A date means the start of that day in the
deployment's time zone. For a timestamp, nixie uses its stated offset. Pass `null` on edit to
cancel. Nixie checks for due notes at startup and every minute. When nixie retires a note, it clears
the date and keeps every version and link, so `notebook.unretire` can restore the note without
retiring it again.

For permanent removal, see [forgetting](forgetting.md).

## Moments and expiry

A kept moment is a saved range of records on one thread. A task started with `memory: read` can use
the moment read tool to open that range on another thread, as any task can read any thread of the
[log](event-log.md#reading-the-log-from-a-tool). A task started without memory gets neither the
memory blocks nor the memory tools.

When expiring events by age, drop eligible payloads and keep their records. Exclude payloads in a
kept moment, even if nixie saved the moment after expiry began but before it removed the keys.

## Forgetting an item

Bind a single-item forget to the revision the caller saw. At the start, hide the item from recall
and edits, and clear its index entries. The job can take longer to destroy the keys. Destroying the
item's key family leaves gaps in history and makes proposals of an older release that were sealed
under those keys unreadable.

Use memory to identify the sessions and saved turn inputs to clean up during
[forgetting](forgetting.md). Mark the local forget complete after cleanup. If a forget stops after
the item becomes unreadable, retry it to finish.

Once forgetting starts on a source record, refuse writes that cite it. Capture the affected item IDs
in the same commit so nixie can find them after a restart. When purging evidence of an older
release, remove old versions that quote the record. Keep the current text readable. If the current
text shares a key the purge must delete, reseal the text first. If an item forget owns the keys,
wait for it to finish before forgetting the source record.
