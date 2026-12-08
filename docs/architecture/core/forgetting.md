# Forgetting

nixie forgets by destroying keys, never by editing the log. Text that the user may want gone is
sealed under a key that only the key store holds, so once the key leaves the key store, the live
server can no longer open the sealed bytes left in the log and in database copies. An older key
backup can still open them until a newer key backup replaces it, and a model provider that already
received the text in a turn keeps it. Every forget of a kind that a store registers with the erasure
runner, and every expiry of old tool results, connector results and helper notes, passes through
that runner, which records the start, deletes the keys, cleans each copy of the text that the start
captured, and records the finish. Each step repeats safely, so a forget that a crash cuts short
finishes at the next start whose stores can run it.

Erasable fields are the part of a record that nixie seals: the log keeps a record's envelope and
payload in clear, and seals its erasable fields, and each of its attachments apart, under one key
per record. The key store is a separate SQLite file that holds each key, wrapped by the deployment
key. An erasure is one forget of one target, such as a note, a record or the whole conversation,
from its start record to its finish record. An erasable is what a store registers with the runner
for one kind of target: a descriptor of the record kinds it covers, and the methods the runner calls
at each step. Turn inputs are the copies nixie keeps of the requests it sends to a model while the
turn-input log is on.

[The event log](./event-log.md) owns records, the writer and write transactions.
[The database](./database.md#the-key-store) owns the key store's file, why it takes no migrations,
how a key delete leaves no bytes on disk, the order of a reset of the whole server, and why key IDs
are random. [Memory](./memory.md) owns the forget of a memory item and the evidence purge.
[Backups](../platform/backups.md) owns backup sets and their snapshots.
[Conversation turns](./conversation-turns.md) owns sessions and turn inputs.

## Erasable fields and the key store

The log writes a fresh key for each record that carries erasable fields or attachments, and seals
the fields under it with the key's ID bound in, so a blob read under another record's key fails. Put
every piece of text that the user may want forgotten into a record's erasable fields. A forget never
touches the payload or the envelope, so text there outlives every forget, every expiry and every
reset of the conversation. The forget of a purchase keeps the amount for this reason: the amount
sits in the payload, and only the item is sealed.

A reader of a sealed record sees its erasable fields as `readable`, `shredded` when the key is gone,
or `unreadable` when the key is there and the read still fails, because the deployment key does not
unwrap the key or the blob does not decode. Treat only `shredded` as forgotten, because an
unreadable record still has its key.

The key store holds more than the keys of log records: memory items, connection tokens, vault
entries and turn inputs keep keys of their own. Several modules delete keys directly, outside the
runner, such as for a spent mail arrival, a rejected memory proposal, a forgotten MCP sign-in or a
replaced vault secret. A direct delete makes a backup due only when it writes a keys-destroyed
record, as the vault's lock, unlock, sweep and copy replacements do. After any other direct delete,
a key backup that holds the key keeps it until the next scheduled backup replaces that backup. A
reset of the whole server deletes every key directly too.

## Which records each forget takes

Every record kind that carries erasable fields sits in exactly one list of one erasable's
descriptor:

- the kinds that the erasable's own forget takes, such as a note's records for the note forget;
- the kinds that a forget of one record may target;
- the kinds that a record forget never targets, such as a change to the definitions. A kind here can
  still lose its keys another way: a mail arrival's key goes when its wake is spent or its
  connection is forgotten.

A server test fails the build until a new kind sits in exactly one list, and fails a kind with no
erasable fields that sits in any list. The kinds that a record forget may target also live in a
generated list in the API contract, and a check fails when the committed list differs from the
descriptors. A record forget refuses a kind outside that list, and 2 records of listed kinds:

- a record of a site or mail-domain place, because the place keeps its IDs in clear in the payload,
  so a forget would erase nothing;
- a record of a queued action with neither an outcome nor a cancel, because the action still reads
  its arguments when it runs.

The [runbook for declaring an erasable kind](../../runbooks/declare-an-erasable-kind.md) gives the
steps.

## The order of an erasure

```mermaid
flowchart TD
  begin[start transaction] --> remove[remove from reads]
  remove --> children[find children]
  children --> revoke
  revoke --> sandboxes[destroy sandboxes]
  sandboxes --> keys[delete keys]
  keys --> cleanup[clean each new member]
  cleanup --> scan[add new children and delete late keys]
  scan -->|found something new| children
  scan -->|nothing new| inputs[remove turn inputs]
  inputs --> finish[finish transaction]
```

A fresh start commits the caller's own writes, the store's check of the target and the start record
together, or none of them. A store refuses a target that is gone, changed since the caller read it,
or already being forgotten, and the refusal rolls back whatever the caller wrote in the same
transaction, such as the client action that asked for the forget. A record forget that finds its
start already written accepts it instead, and commits the caller's client action in a transaction of
its own.

In the start transaction the store also captures what the erasure needs once the target can no
longer be read: its keys, by ID or as a whole family or thread, the sandboxes that ran on it, the
sessions and memory items that quote it, and the threads whose turn inputs hold it. After the keys
go, nothing can read these from the target's sealed fields. The capture holds IDs, sequences and
switches, and no erasable text, because the start record stays in the log after the forget.

Once the start commits, the store removes the target from the places a read would find it, such as
the search index or a record's files. Some readers, such as the image gallery, also hide a target as
soon as a start record names it. A reader that goes straight to the log can still open the text
until its key goes. A crash can skip this removal, and a retry never runs it again, so repeat each
removal in the store's cleanup.

Each step that needs the readable text runs before the runner deletes the keys, and each step that
removes a copy of the text runs after them and repeats safely. There are 2 exceptions:

- the removal at the start, which already deletes some copies, such as a record's files and a
  connection's mail-wake keys;
- the close of each open turn-input capture when the runner takes up the tree, which deletes the
  capture's key before any sandbox goes.

- The runner revokes a connection while the key that seals its token is still in place, because the
  revocation sends that token. The revocation sends at most once. It records its outcome in the log,
  and at the next start the server records `unknown`, without sending, for each forget that crashed
  before recording one.
- The runner destroys the code sandboxes of each batch of erasures before it deletes the keys of
  that batch, because a code sandbox holds clear text. When a sandbox does not go, the keys of that
  batch stay and the forget stays open, but keys that an earlier batch or either exception deleted
  stay deleted.
- The cleanup invalidates each session that can hold the text, removes the target from the search
  indexes and finishes the purge of the memory items that quote it. A read that raced the forget can
  add a search row after the removal at the start, so the cleanup of a record or of the conversation
  also removes every search row whose key is gone. Each member of the tree gets one cleanup in each
  attempt.
- After the cleanup, the runner looks again for children and for late keys: records that hold the
  target's text and were written after the start, such as a later record about the same place. A new
  child goes through the revocation, the sandboxes, the keys and the cleanup in turn. A late key the
  runner deletes at once, with no cleanup after it, and the scan repeats until it finds nothing new.
  The finish transaction scans for late keys one last time and deletes any it finds, so no log write
  lands between that scan and the finish. It looks for no new child there.

The runner holds turn-input capture closed from the moment it takes up a tree until it has removed
the tree's turn inputs, so no new turn input records the text while the keys and copies go. It
removes the turn inputs of the threads the capture named, of the task threads the session cleanup
reached, and of any other thread from the target's sequence on, or every turn input when the forget
has no sequence, then releases the hold, and only then writes the finish records. A forget that
cannot remove a turn input stays open.

The finish transaction writes the finish record, any record the store adds, such as the conversation
reset's own record, and, when backups are on, the backup floor, which marks the backup sets that can
still hold a deleted key, as [Forgetting and backups](#forgetting-and-backups) says. The log and the
key store are 2 files with no shared transaction, so the keys go before the finish record is
written: a crash between them leaves an open erasure whose keys are already gone. A retry then runs
every step again, the revocation, the sandboxes, the key deletes and the cleanup included, before it
writes the finish, so make each step a store supplies safe to repeat.

## Children

A target can reach other targets, such as a record and the images whose bytes it holds. The runner
starts an erasure for each child under its parent, joins a child that already has an open erasure,
and finishes each child before any parent that reaches it, so a parent's finish record means its
children's keys are gone. A cycle, such as an image and its record, breaks that rule at one edge:
the runner walks the tree from the root and visits each member once, so every member finishes once
and the root finishes last, whatever order the open erasures read in after a crash. A child that two
parents reach also finishes once.

Write a store's children step to return every target that holds the parent's text, because a target
it misses keeps its keys. Refuse a child as stale only when it changed after the runner read it. The
runner reads a stale child again, and treats every other refusal as a target that is gone, whose
keys it never deletes. That includes a child that another caller began after the runner looked for
an open erasure, so the parent can finish before that child's own erasure does.

## A forget cut short

An erasure is open while the log holds its start record and no finish record. At each start, the
runner finishes every open erasure whose tree has a registered root, children before parents, and
the server retries that pass until it succeeds before the task runners, the turn-input intake, the
stuck watch and the expiry sweep start. None of them then reaches a target that is half forgotten. A
tree whose root no store registered, such as one of a feature that is off, stays open, children
included, until a store registers that kind. For that reason, register a kind whether or not its
feature is on when its forget can finish without the feature. The runner also starts the forgets
that an earlier release's pipelines left open, for each store that can read them.

The runner runs one tree at a time, so a retry of a forget, or the pass at start beside it, waits,
reads the open erasures again and runs only what is still open. A start runs at once, outside that
queue, and so does a call from inside a tree the runner is already running, such as the purge of a
memory item whose own forget is open, which would otherwise wait on itself. For the same reason, a
tool that a turn calls only begins its forget and leaves the finish to its caller, because the
cleanup can wait for that turn to end.

A watch retries each tree that holds an erasure open past the stuck threshold in the config, younger
members included, and logs an alert for each erasure still open at or past the threshold after the
retry. It leaves a tree with no erasure that old alone, because the step that began it may still be
running it. The user's screen and the assistant's tools show stuck forgets by kind and any short ID,
never by an erasure's own ID, and their retry takes every stuck tree at once.

## Expiry

A sweep at each start, and on a timer after it, expires tool results, connector results and helper
notes once they are older than the expiry age in the config. An expiry is an erasure with no
children, no sessions and no indexes to clean. It deletes the key of each record's erasable fields
and leaves the clear payload readable. Nothing stops a session from reading such a record later,
such as a connector result that an action's outcome shows, and the session then finds its erasable
fields shredded. An expiry never takes a record that a kept moment covers, a moment being a range of
records in one thread that nixie keeps whole. A moment kept after the expiry started spares its keys
too: the runner reads the spared keys in the same write transaction that deletes the rest, so no
write commits in between.

The log keeps a table of the keys each expiry named at its start, and a thread on screen shows a
record as expired when an expiry named its key and the key is gone. A key that a moment spared stays
in that table, so a key in it did not always age out.

## Resetting the conversation

A reset of the conversation is an erasure of the conversation's whole thread. Before its start it
closes the API, stops every task, destroys the conversation's own sandboxes and writes a record that
ends the model session, and when any of these fails, it starts no erasure. The agent CLI keeps the
conversation's transcript on its sandbox's disk, so a sandbox that survived would resume it. The
session record commits on its own, so a crash or a refusal between it and the start leaves the
session ended with no reset under way. The code sandboxes that ran on the thread go later, as in
every erasure. The reset writes its own reset record in the finish transaction, so the reset and the
finish land together.

## Forgetting and backups

A backup keeps the keys apart from the data: the sealed database goes to a data repository, and the
key store to a key repository. When the backup job publishes a set, it removes every other key
snapshot, so old data backups need no change after a forget. A forget that deleted a key is complete
in backups once a set that started after its finish record publishes. Until then an older key
snapshot can still open the forgotten data, and a job that fails before it removes the old snapshots
leaves them in place. [Decision 0007](../../decisions/0007-crypto-shredding.md) gives the reasons
for this design.

Each finish record makes a backup due at once, ahead of any scheduled backup, except while nixie is
paused after a restore, when it stages no set. The finish transaction also writes the backup floor,
the newest set that started before the newest finish record, because such a set's key copy can hold
a key the forget deleted. The backup job checks the floor after each snapshot it writes, and
withdraws a set that the floor covers. A floor that moves after the last check lets that set
publish, and the forget stays incomplete in backups, because only a set that started after its
finish counts.
