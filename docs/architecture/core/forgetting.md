# Forgetting

nixie forgets sealed content by destroying the keys that open it. The event log keeps the record and
its open fields, so it still shows that something happened after its text and attachments become
unreadable. When nixie forgets content, it can also remove copies in search entries, session files
and saved requests to the assistant. With backups on, nixie can finish local erasure while an older
key snapshot still holds the keys to the content.

```mermaid
flowchart LR
    Start["Durable start"] --> Local["Local erasure"]
    Local --> Finish["Local finish"]
    Finish -->|Backups enabled| Set["Backup set with log head at or after the finish"]
    Set --> Receipt["Successful receipt after old keys are pruned"]
```

Sealing means encrypting content under a key that nixie can discard. An erasure is the work nixie
records and resumes to remove those keys and clean up the copies it manages.

Before changing what nixie seals, what a forget reaches, or when erasure completes, trace the
affected keys and copies in the code. Check what stays readable after local erasure and after backup
erasure.

See the [event log](./event-log.md) for the record and projections that remain, and the
[database](./database.md) for where nixie keeps the keys. See
[conversation turns](./conversation-turns.md) for how nixie adds text to sessions and saved
requests, and [memory](./memory.md) for when nixie keeps a memory item after purging its evidence.
See [backups](../platform/backups.md) for how nixie ships and restores copies.

## Sealed content

Put content a forget must reach in erasable fields or attachments. The log seals both with AES-GCM
under one fresh record key. Delete that key to make both unreadable. The log binds ciphertext to the
key ID and attachments to their position. nixie uses the deployment key to unwrap stored keys. It
cannot recreate a deleted key.

Report a missing key as shredded. Report a failed unwrap or decryption as unreadable. The runner
cannot erase copies sent to a model provider or readable exports made before erasure.

## The erasure runner

In each store, declare what belongs to a target and which copies to erase. The runner records the
start and finish durably, and the server wires in cleanup across stores. Capture the scope while the
target is readable so the runner can find copies on retry after deleting the key. The store's start,
the caller's transactional write and the start record commit together, so a refusal rolls back the
caller's write. The store can hide the target as soon as the start commits, while the erasure is
still open.

Revoke credentials while the runner still has the keys needed to open them. In each batch, destroy
the identified code sandboxes before deleting that batch's keys, because a sandbox can still hold
clear text. The runner closes open captures and blocks new captures until it removes the saved
requests in scope. If cleanup fails after the runner deletes a key, the erasure stays open and the
key stays deleted. Use secure deletion in the key store and require a checkpoint that truncates the
write-ahead log, where deleted key bytes could remain.

Make cleanup safe to repeat. At startup, resume pending erasures, including those from older forget
paths, before starting claim pools or accepting turn input. The runner leaves an erasure open if its
handler is missing. The watcher retries an erasure tree when an erasure in it has been open at least
as long as the configured limit. The runner serializes top-level finishes. Let a finish called from
within a running erasure proceed so a purge can wait on an open item forget without deadlocking.

Finish the root after the erasures it starts or joins. Track targets across the walk and finish each
shared target once, because following links from a record to an image can lead back to the same
record. Rescan for children and late keys, such as an image imported during cleanup. Keep the final
scan for late keys under the writer that commits the finish, so a write cannot slip between them.
Commit the store's closing records with the finish.

## What a forget reaches

For each record kind with erasable fields, use the store's forget, use the general record forget, or
mark the kind as ineligible for forgetting. The server tests that classification and generates the
public record-forget list from the descriptors. For a root record forget, accept a record on the
named thread or an eligible unthreaded place record. Exclude site and mail domain place records that
carry their identity in the open payload. When starting a record forget, refuse unfinished queued
actions because nixie still needs their arguments. Recheck eligibility at the write boundary. Stores
can also refuse missing targets or stale versions. When a record or image forget is retried, the
runner can resume open work or reuse a completed result.

Follow the places where nixie copied the content when you change a forget's scope.

When any erasure but an expiry finishes, nixie removes the key of every transcript record on every
thread, and invalidates each such thread, because a tool can copy the forgotten text into a
transcript on any thread. A record forget also cleans the session of every open started task and of
every definition's task, because any task can read any thread with `log.read`.

- When nixie forgets a record, it can follow related personal-place records, copies of a task brief
  or report, and screen pictures or image offers. When nixie forgets an image, it follows the
  records that contain or refer to the image because those records hold the keys. During record
  cleanup, nixie removes search entries and files, invalidates affected sessions, and removes copies
  quoted by memory items by finishing the evidence purge.
- When nixie forgets a memory item, it deletes the whole family of keys to erase past versions. An
  evidence purge can keep the current text readable. Use the note or moment forget for a note or
  moment because a single record in its history cannot cover all its sealed content.
- When resetting a conversation, stop its work and destroy its sandbox before erasure begins,
  because nixie can resume the transcript from the sandbox disk. The reset removes the thread's
  record keys, code sandboxes and saved web links, and purges memory evidence from that thread.
  Before it stops the work, the reset cleans the session of every open task, as a forget of the
  thread's last record does, and then starts no task turn until the stop, because any task can read
  the conversation with `log.read`. The reset also removes every saved request, on any thread, that
  nixie took in at or after the conversation's first record since the last reset, because any task
  can read the conversation with `log.read`.
- When forgetting a text, remove the text and its copies in arrivals and task wakes. Keep the
  provider message ID so polling cannot import the text again. When forgetting a connection, stop
  using the credential and record the revocation outcome, which can be unknown, before deleting the
  credential keys. When forgetting a vault entry, wait for reads and fills to finish. The runner can
  clear the site's browser state. If the vault is off, the runner leaves the forget open.

When a forget limits which saved requests to remove by thread and log position, remove requests and
their keys on the named threads. Include cleaned session threads when the store asks. On other
threads, include the log position itself because a request received at that position can hold the
text. If the scope calls for removal without a position, remove all saved requests.

When expiring old tool results and action outcomes, use the same runner and keep the record of the
work. Recheck keys covered by a kept moment under the writer that guards the deletion, so a moment
kept after expiry starts can still protect its content.

## Forgetting and backups

With backups enabled, record the backup floor when committing the local finish. The floor is the
highest set number whose recorded log head precedes the finish. When nixie writes a closing record,
it schedules a fresh copy without waiting for the backup interval. Take the backup job's lock when
withdrawing stale staged copies so the server leaves files alone while the job uses them. The job
checks the floor before shipping and after writing snapshots so it can discard snapshots for a
withdrawn set before replacing older key snapshots. If the erasure finishes after the last check,
the job can still publish a set whose log head precedes the finish.

Count the forget as covered when nixie records a successful receipt for a set whose recorded log
head includes the closing record. On a successful publish, the backup job keeps the new key
snapshot, removes older key snapshots, prunes the unreferenced bytes and checks the key repository.
Prune after removing a key snapshot because its key bytes remain recoverable until the prune. Keep
older data snapshots under their own retention rules because opening their sealed fields requires
the deleted keys. Use key repository storage that allows deletion of old versions and blobs.
Immutable retention or unmanaged object versions can keep keys beyond the job's reach.

With backups enabled, backup erasure remains pending during local cleanup. If nixie reports a failed
backup receipt, a later set that covers the forget can still complete it. With backups disabled,
nixie reports backup erasure as off. To fetch a restore from the managed repositories, the job pairs
the newest key snapshot with compatible data, so an older data snapshot cannot bring back text whose
keys are gone. Someone with a separate copy of the old data and keys can still open the text with
the deployment key.
