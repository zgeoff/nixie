# Forgetting

nixie forgets sealed content by destroying the keys that open it. The event log keeps the record and
its open fields, so it still shows that something happened after its text and attachments become
unreadable. A forget can also reach copies that nixie kept outside the sealed record, such as search
entries, session files and saved requests to the assistant. With backups on, local erasure can
finish while an older key snapshot can still open the content.

```mermaid
flowchart LR
    Start["Durable start"] --> Local["Local erasure"]
    Local --> Finish["Local finish"]
    Finish -->|Backups enabled| Set["Backup set with log head at or after the finish"]
    Set --> Receipt["Successful receipt after old keys are pruned"]
```

Sealing means encrypting content under a key that nixie can discard. An erasure is the work nixie
records and resumes to remove those keys and clean up the copies it manages.

The [event log](./event-log.md) describes the record that stays and its projections, and the
[database](./database.md) describes where nixie keeps the keys.
[Conversation turns](./conversation-turns.md) describes how sessions and saved requests get their
text. [Memory](./memory.md) owns the rules for keeping a memory item after its evidence is removed.
[Backups](../platform/backups.md) describes how nixie ships and restores the copies.

## Sealed content

Put content a forget must reach in erasable fields or attachments. The log seals both with AES-GCM
under one fresh record key in `modules/log/src/record/`, so deleting that key opens a gap for both.
The seal binds ciphertext to the key ID and attachments to their position. The deployment key
unwraps stored keys and cannot recreate a deleted key.

Keep the distinction between a missing key and unreadable content. The record reader reports a
missing key as shredded and a failed unwrap or decryption as unreadable. Copies a model provider
already received, and readable exports made before erasure, are outside its reach.

## The erasure runner

Stores declare what a target owns and which copies a forget must follow. The runner in
`modules/log/src/erasure/` owns the durable start and finish, and the server wires in cleanup across
stores in `apps/server/src/erasure/`. Capture the scope while the target still reads, so a retry can
find copies after the key goes. The store's start, the caller's transactional write and the start
record commit together, so a refusal rolls back the caller's write. The store can hide the target as
soon as the start commits, while the erasure is still open.

Revoke credentials while the runner still has the keys needed to open them. In each batch, destroy
the identified code sandboxes before deleting that batch's keys, because a sandbox can still hold
clear text. The runner closes open captures and blocks new captures until it removes the saved
requests in scope. If cleanup fails after a key is deleted, the erasure stays open with that key
gone. The key store uses secure deletion, and the runner requires a checkpoint that truncates the
write-ahead log, where deleted key bytes could remain.

Make cleanup safe to repeat. Startup runs erasure catch-up before claim pools and turn-input intake
start, including recovery from older forget paths. A missing handler leaves its erasure open. The
watcher retries trees with an erasure at or past the stuck threshold. The runner serializes
top-level finishes. A finish called from within the running erasure can proceed, so a purge can wait
on an open item forget without deadlocking.

Finish the root after the erasures it starts or joins. A record can reach an image that reaches the
same record, so the runner tracks targets across the walk and finishes a shared target once. Rescan
for children and late keys, such as an image imported during cleanup. Keep the final scan for late
keys under the writer that commits the finish, so a write cannot slip between them. Commit the
store's closing records with the finish.

## What a forget reaches

Classify a kind that carries erasable fields under its store's forget, the general record forget, or
the kinds a forget cannot target. The server tests that partition and generates the public
record-forget list from the descriptors. A root record request must target a record on the named
thread or an eligible unthreaded place record. Site and mail domain place records that carry their
identity in the open payload are ineligible. A fresh record forget refuses an unfinished queued
action because it still needs the arguments. Recheck eligibility at the write boundary for a fresh
record forget. Stores can also refuse missing targets or stale versions. A retry of a record or
image forget can resume open work or reuse a completed result.

Follow the places where nixie copied the content when you change a forget's scope.

- A record forget can follow related personal-place records, copies of a task brief or report, and
  screen pictures or image offers. An image forget follows the records it finds with the image or a
  reference to it, because those records hold the keys. Record cleanup removes search entries and
  files, invalidates affected sessions and finishes the evidence purge, which removes copies quoted
  by memory items.
- A memory item forget takes its family of keys, so it reaches past versions. An evidence purge can
  keep the current text readable. A note or moment has its own forget because a record in its
  history cannot stand for all its sealed content.
- A conversation reset stops work and destroys the conversation sandbox before erasure begins,
  because the sandbox's disk can resume the transcript. It removes the conversation thread's record
  keys, code sandboxes and saved web links, and purges memory evidence from that thread.
- A text forget reaches the text and the copies in arrivals and task wakes. It keeps the provider
  message ID so polling cannot import the text again. A connection forget stops using the credential
  and records the revocation outcome, which can be unknown, before deleting the credential keys. A
  vault entry forget waits for reads and fills and can clear the site's browser state. If the vault
  is off, the runner leaves the forget open.

For a forget that scopes saved requests by thread and log position, remove requests and their keys
on the named threads. Include cleaned session threads when the store asks. On other threads the
position is inclusive, because a request taken in at that point can already hold the text. A scope
that calls for removal without a position covers all saved requests.

Expiry uses the same runner to drop old tool results, action outcomes and helper notes while keeping
the record of the work. Recheck keys covered by a kept moment under the writer that guards the
deletion, so a moment kept after expiry starts can still protect its content.

## Forgetting and backups

With backups enabled, the local finish writes a backup floor, the highest set number with a recorded
log head before the finish. A new closing record makes a fresh copy due without waiting for the
scheduled interval. The server uses the backup job's lock when withdrawing stale staged copies, so
it leaves files alone while the job is using them. The job checks the floor before shipping and
after the snapshot writes, so a withdrawn set can discard its own snapshots before replacing older
key snapshots. A set already past the last check can still publish. That set's log head is too early
to cover the forget.

A backup covers a forget when nixie records a successful receipt for a set whose recorded log head
includes the closing record. On a successful publish, the backup job keeps the new key snapshot,
removes older key snapshots, prunes the unreferenced bytes and checks the key repository. Dropping a
snapshot alone leaves its key bytes recoverable until the prune. Older data snapshots can stay under
their own retention rules because their sealed fields need the keys that went away. Use key
repository storage that allows deletion of old versions and blobs. Immutable retention or unmanaged
object versions can keep keys beyond the job's reach.

With backups enabled, backup erasure remains pending during local cleanup. A failed receipt can
report its failure, and a later covering set can still complete the forget. With backups disabled,
nixie reports backup erasure as off. To fetch a restore from the managed repositories, the job pairs
the newest key snapshot with compatible data, so an older data snapshot cannot bring back text whose
keys are gone. A separately kept copy of the old data and keys can still open that text with the
deployment key.
