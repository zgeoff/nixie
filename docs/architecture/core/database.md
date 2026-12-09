# Database

nixie keeps its event log and application state in one SQLite database on one host, so a policy
decision, its approval and the task state can commit together. It keeps the keys for erasable data
in a second SQLite database, so a copy taken before a schema change can hold encrypted data without
keeping the keys that make it readable. The application database records the oldest schema version a
build must understand to open it. The assistant can refer to records by short IDs in place of their
UUIDs.

A wrapped key is a data key encrypted with the deployment key. A short ID is a handle the assistant
can copy from a result into a later call.

The [event log](./event-log.md) covers the writer and its transactions.
[Forgetting](./forgetting.md) covers which keys nixie destroys, [backups](../platform/backups.md)
covers how nixie copies and restores the two files together, and [releases](../platform/releases.md)
covers upgrade compatibility.

## SQLite files

Get the write handles from the writer in `modules/log/src/writer/`. It opens `nixie.db` and
`keys.db` in one local data directory. Startup excludes a second writer and rejects recognized
network filesystems because the locks protect processes on one host. Lock the directory because
closing another descriptor on `nixie.db` can release SQLite's locks on that file. Startup refuses a
restore interrupted during file replacement because the files can come from different backups. The
server can open a finished restore that still needs the server to install its pause.

The Kysely dialect in `libs/db/src/sqlite/` runs SQLite on a worker to keep lock waits off the
server's event loop. Both databases sync their write-ahead log (`-wal`) on commit, so a committed
claim on an outside action survives power loss. Use SQLite to copy a live database because the main
file can lag behind the WAL. SQLite coordinates access through the shared-memory sidecar (`-shm`).
Inspect existing files read-only so a missing file fails the check.

On writable handles, the dialect takes the write lock at transaction start so later writes share the
snapshot of earlier reads. It refuses caller-selected isolation levels and access modes. If SQLite
rolls back a transaction the dialect started, the dialect refuses further statements and commit so a
later write cannot commit on its own. It rejects unsupported bind values before SQLite can turn them
into NULL.

## Migrations

Append a migration at the next free number in `libs/db/src/migrations/` and list it in the index.
Leave released migrations intact so fresh and upgraded databases follow the same sequence. When
nixie loads the migration list, it rejects gaps and duplicate numbers so startup can resume after
the last committed migration. At startup, the runner checks the writer's authority in the same
transaction as the migration and its version update. A failed migration leaves earlier commits
intact, so the next start resumes at the failed migration. The runner disables foreign key
enforcement for table rebuilds so dropping a parent table cannot cascade to its children. A
migration that leaves foreign key violations rolls back before its version can advance.

Before upgrading an existing schema, nixie syncs a standalone copy under a temporary name so a
partial copy cannot pass for a recovery point. The final name is `nixie-schema-<version>.db`. A
build can open a later schema if its migration count reaches the oldest reader stored in the
database. A build below that floor refuses startup and suggests restoring a copy or a backup. Keep
changes additive when the previous release can still open the database. When the previous release
can still open the schema, the release check rejects a unique index on an existing column it writes.
A pause can temporarily require a newer reader so a build that cannot honor the pause stays out. A
migration during a pause preserves the restriction and saves the baseline for when the pause clears.

## Key store

Keep the key store in `modules/log/src/key/` out of the migration runner. An upgrade copy of the key
store would keep keys that nixie later erases. When writing a sealed record in
`modules/log/src/record/`, commit its key first so readers can resolve it as soon as the record
appears. The two files commit separately, so a failed log transaction can leave an unused key
behind. Readers report a sealed payload as shredded when the key is gone and unreadable when
unwrapping the key or decrypting the payload fails.

Keep secure delete enabled on the key store and truncate its WAL after deleting a key. A reader can
pin WAL pages that still hold the deleted key. Treat a busy checkpoint as unfinished cleanup even
when the key row is already gone.

## Key store IDs

Use `crypto.randomUUID()` for standalone key store IDs. A restore can rewind the log sequence, so
deriving a key ID from a sequence could let a deletion aimed at an old key remove a new one. For a
memory item's key family, use the item's random UUID as the root and append a slash and a fresh UUID
for a child key. Family deletion matches that root and its slash-delimited children, even if the
root key is already gone.

## Short IDs

Use `createShortID` from `libs/db/` to draw random short IDs. Persist the ID so later calls can
resolve it in the scope of the tool. Handle collisions in that scope, because a random draw alone
can name an existing record. The proposal writer retries its own draws on collision, while a
replacement that keeps its predecessor's ID resolves to the newest proposal.

Preserve the deterministic UUID mapping for older memory records without a stored short ID so
migration, replay and lookup agree. Keep the action short ID nullable so old log records without one
can still replay. The web fetch and search [link IDs](../connectors/outbound-requests.md) are scoped
to a conversation session.
