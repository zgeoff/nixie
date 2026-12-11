# Memory

nixie keeps facts and notes that the assistant can use across sessions. An assistant's write can
change what a later session learns, so nixie checks the user's authority before applying it. Nixie
holds proposed changes for the user's review and excludes them from recall. The user can retire an
item to take it out of recall or forget it to destroy the stored content.

A memory item is a saved statement. Its provenance records who wrote it and under what authority.
Evidence is a quote from a source message that backs the statement or shows the user's intent to
retire it. An item about the user has the subject `owner`. A shared item records something between
the user and nixie. A self-note records something about nixie in its own voice.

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

## The write gate

```mermaid
flowchart LR
    A["Assistant requests a gated memory write"] --> P["Policy decision"]
    P -->|Denied| R["Refusal"]
    P -->|Memory evaluates the write| G["Write gate"]
    G -->|Passes| W["Item change and notice"]
    G -->|Needs review| Q["Memory proposal"]
    G -->|Invalid caller or write| R
```

Check whether the tool call can proceed at the [decision point](../policy/decision-point.md). Skip
the quote, destination and checker tests when an allow rule covers the write, because the user has
already consented. Send the write to review if its text or labels contain invisible format
characters. To cover a photo write, require a rule that checks the image argument. To cover a
self-note write, require a rule that checks the subject. For a photo in a self-note, require one
rule that checks both.

For an ordinary text write without a covering rule, require a quote that matches the user's typed
words. Exclude pasted or dictated spans and quoted blocks. Use record citations beyond the
recent-message window only within the caller's log scope. Check destination-like tokens in the text
and labels separately against the user's typed words in the turn's message or eligible linked
messages. A quote can support the fact while the destination still needs review.

Give the checker the source message with evidence and pasted spans marked, the proposed text and any
proposed end time. Keep the rest of the conversation out of that check. The checker must confirm the
user asserted the statement, including the time limit if supplied. Send the write for review if the
checker is uncertain or times out. If the write applies, record its provenance and a notice so the
user can see and undo the change. Recheck the evidence and the definitions used by the checker at
commit. Nixie can forget the source or update the definitions while the checker is answering.

Without a covering rule, send photo writes, self-note text writes, subject changes, label-only edits
and pins to review. A task without a self-note grant or covering rule cannot write self-note text or
labels. If a task can call the tool only through that grant, refuse writes about the user and moves
of self-notes to another subject. If no rule covers a retirement request, require the thread to have
recalled the target text version and check a quote in which the user asks to retire it. If no ask
rule applies, the conversation and tasks with the self-note grant can retire self-notes without that
quote.

## Memory proposals

Store the encrypted proposed change and its evidence in memory. Keep the shared answer and
settlement in [approvals](../policy/approvals.md). When merging matching open proposals across
threads, keep the original change bound to the answer and include the joining thread in settlement.
Keep retirement requests separate.

Bind the answer to the stored action hash. Check the deadline and target again when applying the
change, and commit approval with the item change so a failed write does not consume the approval.
Bind an edit proposal that includes labels to the revision. If the proposal omits labels, allow it
to apply after a label edit if the text version matches. If the user replaces the proposed text,
drop the proposed quote as evidence for the replacement.

Nixie can pause approval of a new item if it finds a close match among live items with the same
subject. The user can then revise the matching item or save a separate one. Check again at commit so
two concurrent approvals cannot both pass the same duplicate check.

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

## Moments and expiry

A kept moment is a saved range of records on one thread. A task started with `memory: read` can use
the moment read tool to open that range on another thread, as any task can read any thread of the
[log](event-log.md#reading-the-log-from-a-tool). A task started without memory gets neither the
memory blocks nor the memory tools.

When expiring events by age, drop eligible payloads and keep their records. Exclude payloads in a
kept moment, even if nixie saved the moment after expiry began but before it removed the keys.

## Forgetting an item

Bind a single-item forget to the revision the caller saw. At the start, hide the item from recall
and edits, clear its index entries and mark its evidence ineligible for another automatic write. The
job can take longer to destroy the keys. Destroying the item's key family leaves gaps in history and
makes proposals sealed under those keys unreadable. Keep new-item proposals pending even when
forgetting all saved items, because each proposal has its own key.

Use memory to identify the sessions and saved turn inputs to clean up during
[forgetting](forgetting.md). Mark the local forget complete after cleanup. If a forget stops after
the item becomes unreadable, retry it to finish.

Once forgetting starts on a source record, refuse writes that quote it. Capture the affected item
IDs in the same commit so nixie can find them after a restart. When purging evidence, remove old
versions and lapse open proposals on the affected item. Keep the current text readable. If the
current text shares a key the purge must delete, reseal the text first. If an item forget owns the
keys, wait for it to finish before forgetting the source record.
