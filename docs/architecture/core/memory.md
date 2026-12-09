# Memory

nixie keeps facts and notes that the assistant can use across sessions. An assistant's write can
change what a later session learns, so nixie checks the user's authority before applying it. A
proposal holds a change for the user's review, outside recall. The user can retire an item to take
it out of recall or forget it to destroy the stored content.

A memory item is a saved statement with its provenance, which tells who wrote it and on what
authority. Evidence is a quote from a source message that backs the statement or shows the user's
intent to retire it. An item about the user has the subject `owner`. A shared item records something
between the user and nixie. A self-note records something about nixie in its own voice.

The [event log](event-log.md) owns the records from which memory rebuilds its views.
[Conversation turns](conversation-turns.md) owns how a session opens and resumes.

## Versions and revisions

Keep the item's short ID stable across edits so the assistant can refer to the same item across
sessions. Recall tracks the text version the assistant received. Bind direct edits to the revision
the caller saw, since a label-only edit advances the revision without changing the text version.

Labels give an item a gist for the index, a topic for grouping and phrases that can bring it into a
turn. Keep labels encrypted with the item and group by decrypted topic names in memory. A stored
topic ID or hash would still identify the topic after nixie erased the item's keys.

Retirement preserves history for inspection and restoration. Recall treats an item past its end time
as retired before the sweep records the retirement, so a delayed sweep cannot keep it in the pinned
core or normal recall. Undo of a text write adds a version from readable history. Undo of the first
write retires the item.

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

The [decision point](../policy/decision-point.md) decides whether the tool call can proceed. A
covering allow rule supplies the user's consent, so the gate skips quote, destination and checker
tests. Invisible format characters in the proposed text or labels still send the write to review. A
photo needs a rule that checks the image argument, and writing a self-note needs one that checks its
subject. When both apply, one rule must cover both.

For an ordinary text write without a covering rule, require a quote that matches the user's typed
words. Exclude pasted or dictated spans and quoted blocks. A record citation can reach beyond the
recent-message window, within the caller's log scope. Check destination-like tokens in the text and
labels separately against the user's typed words in the turn's message or eligible linked messages.
A quote can support the fact while the destination still needs review.

The checker sees the source message with evidence and pasted spans marked, plus the proposed text
and any proposed end time. Keep the rest of the conversation out of that check. The checker must
confirm the user asserted the statement, including the time limit if supplied. An uncertain verdict
or a timeout leaves the write for review. If the write applies, record its provenance and a notice
so the user can see and undo the change. Recheck the evidence and the definitions used by the
checker at commit. A forget or a change to the definitions can land while the checker is answering.

Without a covering rule, photo writes, self-note text writes, subject changes, label-only edits and
pins go to review. A task without a self-note grant or covering rule cannot write self-note text or
labels. A tool held solely through that grant cannot write about the user or move a self-note to
another subject. Retirement has its own test of intent. Without rule coverage, the usual path needs
a prior recall of the target text version in the thread and a checked quote asking to retire it.
Absent an ask rule, the conversation and tasks with the self-note grant can retire self-notes
without that quote.

## Memory proposals

Memory owns the encrypted proposed change and its evidence. [Approvals](../policy/approvals.md) owns
the shared answer and settlement. Matching open proposals can merge across threads. The original
change stays bound to the answer, and the joining thread shares in settlement. Retirement requests
stay separate.

Bind the answer to the stored action hash. Check the deadline and target again when applying it, and
commit approval with the item change so a failed write does not consume the approval. An edit
proposal carrying labels binds the revision. An edit proposal without labels can still apply after a
label edit if the text version matches. If the user replaces the proposed text, drop the proposed
quote as evidence for the replacement.

Approval of a new item can pause on a close match among live items of the same subject. The user can
then revise the matching item or save a separate one. Check again at commit so two concurrent
approvals cannot both pass the same duplicate check.

## Memory in a session

Give a session with memory the pinned core, which holds full text, and a budgeted index of unpinned
items. The index gives the assistant short IDs and gists, so it can open an item as needed even when
the opening shows only part of a topic. Report changes to the pinned core on resumed turns, since
the opening copy stays in the session. Enforce the pinned budget on edits as well as pins, since a
longer item can put the core over budget without adding a pin.

A turn can bring in items whose trigger phrases match incoming text. Automatic retrieval skips pins,
text versions the session already holds and items written in that thread during the session.
Explicit recall can still fetch them. Recheck which items the assistant can receive under the same
lock that starts a forget, and record their IDs and text versions without copying their text into
the recall record.

## Moments and expiry

A kept moment names a range of records on one thread. A task started with `memory: read` can use its
moment read tool to open that range on another thread without a separate log grant. A task started
without memory gets neither the memory blocks nor the memory tools.

Age-based expiry drops eligible event payloads while keeping their records. A kept moment protects
payloads within its range from expiry, even when the moment was kept after expiry began but before
the keys were removed.

## Forgetting an item

Bind a single-item forget to the revision the caller saw. At the start, hide the item from recall
and edits, clear its index entries and mark its evidence ineligible for another automatic write. The
job can take longer to destroy the keys. Destroying the item's key family leaves gaps in history and
makes proposals sealed under those keys unreadable. A new-item proposal holds its own key, so even
forgetting all saved items leaves it pending.

Memory identifies the sessions and saved turn inputs that [forgetting](forgetting.md) must clean up.
Mark the local forget complete after cleanup. A retry can finish a forget that stopped after the
item became unreadable.

Once forgetting starts on a source record, refuse writes that quote it. Capture the affected item
IDs in the same commit, so a restart can find them. An evidence purge removes old versions and
lapses open proposals on the affected item while preserving readable current text. If the current
text shares a key the purge must delete, reseal it first. A record forget waits for an item's open
forget when the item forget owns the keys.
