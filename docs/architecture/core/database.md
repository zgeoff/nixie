# Database

nixie keeps its event log and application state in one SQLite database on one host, so a policy
decision, its approval and the task state can commit together. It keeps the keys for erasable data
in a second SQLite database, so a copy taken before a schema change can hold encrypted data without
keeping the keys that make it readable. The application database records the oldest schema version a
build must understand to open the database. The assistant can refer to records by short ID without
passing their UUIDs.

When you change database access, migrations, key storage, or record IDs, read the matching section.
Trace the affected write, upgrade, or lookup in the code before editing.

A wrapped key is a data key encrypted with the deployment key. The assistant can copy a short ID
from a result into a later call.

Read about the writer and its transactions in the [event log](./event-log.md). For which keys nixie
destroys, see [forgetting](./forgetting.md). For how nixie copies and restores the two files
together, see [backups](../platform/backups.md). For upgrade compatibility, see
[releases](../platform/releases.md).

## SQLite files

Get the write handles from the writer. It opens the application database and key store in one local
data directory. At startup, nixie excludes a second writer and rejects recognized network
filesystems because the locks protect processes on one host. Lock the directory because closing
another descriptor on the application database can release SQLite's locks on that file. nixie
refuses to start after a restore interrupted during file replacement because the files can come from
different backups. Only the server can open a finished restore that still needs a restore pause.

The Kysely dialect runs SQLite on a worker to keep lock waits off the server's event loop. Both
databases sync their write-ahead log on commit, so a committed claim on an outside action survives
power loss. Use SQLite to copy a live database because the main file can lag behind the WAL. SQLite
coordinates access through the shared-memory sidecar. Inspect existing files read-only so a missing
file fails the check.

On writable handles, the dialect takes the write lock at transaction start so later writes share the
snapshot of earlier reads. It refuses caller-selected isolation levels and access modes. If SQLite
rolls back a transaction the dialect started, the dialect refuses further statements and commit so a
later write cannot commit on its own. The dialect rejects unsupported bind values before SQLite can
turn them into NULL.

## Migrations

Give each new migration the next free number and add it to the migration list. Leave released
migrations intact so fresh and upgraded databases follow the same sequence. nixie rejects gaps and
duplicate numbers when it loads the migration list. At startup, the runner checks the writer's
authority in the same transaction as the migration and its version update. If a migration fails,
nixie keeps earlier commits and retries the failed migration at the next startup. The runner
disables foreign key enforcement for table rebuilds so dropping a parent table cannot cascade to its
children. If a migration leaves foreign key violations, the runner rolls it back before advancing
the schema version.

Before upgrading an existing schema, nixie syncs a standalone copy under a temporary name so a
partial copy cannot pass for a recovery point. nixie includes the schema version in the copy's final
name. A build can open a later schema if its migration count reaches the minimum reader version
stored in the database. If the count is lower, nixie refuses to start and suggests restoring a copy
or a backup. Keep changes additive when the previous release can still open the database. In that
case, the release check rejects a unique index on an existing column that the previous release
writes to. During a pause, nixie can raise the minimum reader version to block builds that cannot
honor the pause. If nixie migrates during the pause, it keeps the higher requirement and saves the
minimum reader version to restore when the pause clears.

## Key store

Keep the key store out of the migration runner. An upgrade copy of the key store would keep keys
that nixie later erases. When a migration removes records, list the key of each in
`purged_record_keys`. At each start, after the migrations and before any work that reads a record,
the server deletes the listed keys and then their rows. When the server stops between the two
deletes, the next start finishes them. Commit a sealed record's key first so readers can resolve the
key as soon as the record appears. nixie commits to the two files separately, so a failed log
transaction can leave an unused key behind. Readers report a sealed payload as shredded when the key
is gone and unreadable when unwrapping the key or decrypting the payload fails.

Keep secure delete enabled on the key store and truncate its WAL after deleting a key. A reader can
pin WAL pages that still hold the deleted key. Treat a busy checkpoint as unfinished cleanup even
when the key row is gone.

## Key store IDs

Use random UUIDs for standalone key store IDs. A restore can rewind the log sequence, so deriving a
key ID from a sequence could let a deletion aimed at an old key remove a new one. For a memory
item's key family, use the item's random UUID as the root and append a slash and a fresh UUID for a
child key. When deleting the family, match the root and its slash-delimited children even if the
root key is gone.

## Short IDs

Draw random short IDs with the shared generator. Persist the ID so later calls can resolve it in the
scope of the tool. Handle collisions in that scope, because a random draw alone can name an existing
record. The proposal writer draws again on collision. If a replacement keeps its predecessor's ID, a
lookup by that ID returns the newest proposal.

Preserve the deterministic UUID mapping for older memory records without a stored short ID so
migration, replay and lookup agree. Keep the action short ID nullable so old log records without one
can still replay. The web fetch and search [link IDs](../connectors/outbound-requests.md) are scoped
to a conversation session.
