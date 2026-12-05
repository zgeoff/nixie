# Erasable fields

nixie forgets text by destroying keys. Every free-text field of a record, such as message text, tool
arguments or a tool result, sits in the record's erasable fields, encrypted under a key that belongs
to that record alone. The exceptions are:

- A memory version's text is sealed under its item's key, as [Keys](#keys) says.
- A vault entry's label and password never sit in a record. The key store holds each under a key of
  its own, and the entry's records name only the two key IDs.

The keys live in a key store, a SQLite file of their own beside the database. Deleting a record's
key leaves the record in the log with its envelope and payload, and its text unreadable in every
copy of the database that exists, backups included. This is crypto-shredding, chosen for memory in
[0007](../../decisions/0007-crypto-shredding.md). [The event log](./event-log.md) covers the record
the fields belong to.

## Keys

Each record with erasable fields gets a fresh AES-256-GCM key under a random key ID. The deployment
key wraps it with AES-KW before it reaches the key store, so the key store alone decrypts nothing.
The record's fields are encrypted with the key ID bound in as additional data, so a ciphertext
copied onto another record fails to decrypt. A record with no free text and no attachments gets no
key.

An attachment is a block of bytes that belongs to a record, such as an image or an audio file the
user sends with a message. Its bytes are too large for the erasable fields, so they sit in an
attachments table of their own, keyed by the record's sequence and the attachment's position, and
sealed under the record's own key. The key ID and the position are bound in as additional data, so
an attachment copied onto another record, or moved to another position, fails to decrypt. The table
is append-only like the log, and a forget leaves its rows in place, unreadable with the record's
text. The payload holds only what describes an attachment, such as an image's media type or an audio
file's length.

The payload never holds free text, and no projection reads the erasable fields. The one exception is
a memory version's text. The memory store seals it under its item's key, and the payload holds only
that ciphertext, which the [memory store](../memory/store.md#items-and-versions) folds into its
versions table. A forget destroys the item's key, so every copy of the sealed text becomes
unreadable at once, the payload's copy and the versions table's copy alike. A projection rebuilt
after a forget therefore gives the same rows as before, and no plaintext of the text survives
outside the erasable fields. The database holds no full-text index over erasable fields for the same
reason: an index would keep the plaintext after its key is gone. The
[log index](../memory/context.md#the-log-index) that `log.read` searches lives in process memory
only, and each forget removes its rows.

## Declaring erasable kinds

Add each record kind that carries erasable fields to `ErasableRecordKinds` in the module that owns
the kind, beside its entry in `RecordKinds`. The log's `RecordInput` takes `erasable` only for a
kind in that interface, so a write of erasable fields under any other kind fails the type check.
When a kind gains erasable fields, also add it to the forgettable kinds, which are the kinds a
record forget may take, or to one of the groups that a record forget leaves out (see
[forgetting a record](../channels/api.md#forgetting-a-record)). The groups are the records of a
moment, of a memory item and of a note, which the forget of the moment, item or note takes.

Export a static descriptor from each module that owns an erasable kind. It lists the kind, its
erasable record kinds, the record kinds a record forget may take or never takes, and `legacyEnds`,
the end records its forget wrote before it moved to the erasure runner, which still make a backup
due. The shape is `ErasableDescriptor` in `modules/log`. The server registers the descriptors at
start, and `bun run --cwd apps/server forgettable-kinds` generates the contract's forgettable kinds
list from them. Never edit that list by hand, because a CI check fails on a hand edit. A test checks
that each record kind sits in exactly one descriptor list.

The forget of each kind in `erasableKindSchema`, such as a memory item, a note, a moment or a
record, runs through the erasure runner in `modules/log`. For the steps of a forget of an item, see
the [memory store](../memory/store.md#forgetting). The runner writes `erasure.started` and
`erasure.finished` in clear, because a forget must not need the text it deletes. Only
`erasure.started` carries the selection of keys to delete, which is the target's key family and the
keys of any child the forget reaches. `erasure.finished` carries the count of keys removed.

A text that [the phone](../connectors/phone.md) stored forgets as the `text` kind. Its descriptor
lists `phone.text_received` as erasable and leaves no kind to a record forget, because the text's
own forget also captures the arrival and the wakes that showed it.

An entry of [the vault](../connectors/vault.md#forgetting-an-entry) forgets as the `vault_entry`
kind. Its descriptor lists no erasable field, because the label and the password sit sealed under
the entry's two keys, which the forget removes.

The `purchase.recorded` record of the [wallet](../connectors/wallet.md#the-purchase-records) lists
the item that the assistant bought as its one erasable field, and its forget leaves each amount.

The `account.fill_failed` record of a [failed fill](../connectors/vault.md#debugging-a-fill) lists
the report's URL and the field labels as erasable fields. Its forget also deletes the page dump that
the record names, whether or not the vault is on.

## The key store

The key store is `keys.db`, beside `nixie.db` in the data directory. A database backup then holds
only ciphertext, and a key deleted from the key store never returns with a restore of the database.
The key store overwrites deleted content in place, so a deleted key leaves nothing in the file's
free pages. It has no migrations, because the copy nixie takes before a migration would keep every
key deleted after it. Every ID that keys the key store is random, never a sequence
([key store IDs](./database.md#key-store-ids)).

## Removing a key

The erasure runner calls the key removal described here. Removing a key checks the writer epoch
first, so a process that lost the writer role deletes nothing. It then deletes the key and
checkpoints the key store, so neither the file nor its write-ahead log holds the wrapped key
afterwards. A connection that holds a read on the key store blocks the checkpoint, and the removal
then fails until a retry finishes the checkpoint, so it never reports a key gone while it still sits
in the log file.

A record whose key is gone reads as shredded, with its envelope and payload intact. A record whose
key fails to unwrap, such as one wrapped by another deployment's key, or whose ciphertext fails to
decrypt, reads as unreadable. Neither case stops a reader that follows the log.
