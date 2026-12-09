# Releases and upgrades

A nixie release ships the server and web client images from a tested commit. Nixie tags the images
with the release version. The database keeps its own schema version and records a minimum reader
version. When the user rolls back, the older build must also be able to read the configuration and
the files it shares with other programs.

The schema version counts the migrations applied to the database. A build writes the schema version
given by the number of migrations it ships. The reader gate is the minimum schema version a build
must be able to write before it can open the stored schema.

[Deployment](deployment.md) describes how the user runs the release.
[The database](../core/database.md) describes the SQLite files, and [backups](backups.md) describes
how the user restores them.

## Release artifacts

```mermaid
flowchart LR
    Commit[Tested commit] --> Images[Container images]
    Commit --> Gateway[Model gateway binary]
    Gateway --> Assets[GitHub release assets]
    PackCommit[Tested commit] --> Packages[npm tarballs]
    Packages --> Publish[npm publish]
```

Each publishing job in `.github/workflows/` and `scripts/release/` reuses artifacts built by its CI
run. Before tagging images, the publisher refuses any version tag that points to a different digest.
It tags the sandbox images before the server so a tool watching the server tag can find the matching
guests. The server carries their digest-pinned manifest, and the release build refuses a server
bundle that carries a known test-build identifier.

The publisher attaches the deployment config schema, the definitions manifest and rules schemas, and
the Linux x64 model gateway binary to the GitHub release. It verifies the downloaded binary against
the build job's checksum. It uploads `release.json` once the images are tagged and the schemas are
attached. The manifest ties the server, web, backup and sandbox images to the tested commit by
version tag and digest, and carries the migration and config summaries from the release notes.

CI publishes the API contract and the Pulumi Kubernetes component to npm at their packed versions.
The component defaults to the backup image pinned when CI packs it.

## Database upgrades and rollback

The writer takes a local copy of the main database before upgrading an existing schema. In
`libs/db/src/migration/`, the schema version and reader gate commit with the migration, so a failed
migration leaves the database at the last version that committed. A build that writes the stored
schema version or an earlier one runs no migrations. If it falls below the gate, it refuses startup
and points to the local copy named for the highest schema version at or below what the build writes.
If it cannot find such a copy, it directs the user to restore a backup.

Keep released migrations in order and intact. The release check uses the previous release tag when
comparing migration names and schema. When the build still declares the schema readable by the
previous release, the check applies an allowlist to new migration statements. A required column
without a default or a unique index over an existing column can break an older writer even if its
reads work. Raise `oldestReader` in the build schema when a change breaks how an older build reads
or writes the data. The pull request check requires a breaking-change marker for numbered migration
changes and API contract changes beyond documentation. The database checks the stored gate when no
migrations are pending.

The end-to-end rollback check starts a build of the previous release tag on data written by the
current build. It checks database readiness, so a server that listens with an unready database still
fails. It accepts a schema refusal that matches the current build's declared minimum reader. The
cases that seed memory versions and budget entries check startup on data with those rows.

A pause sets the stored gate to keep out releases that cannot honor it. A spending pause requires a
build that knows the spending stop tables. Keep the raised gate in force through migrations while
the pause stands, and restore the migrated baseline when nixie resumes. The log writer reconciles
the gate with the stored pause after migrations, so a log reset that cleared the pause can reopen
the gate on startup.

## Configuration and shared formats

The server can warn about unknown deployment config keys and start after dropping them from the
parsed config. Invalid YAML or invalid recognized values still stop startup. The published config
schema remains strict for editors. CI requires `!` in the pull request title when the config schema
comparison flags a break, such as a newly required key or a value the schema no longer accepts. Roll
back with a sandbox manifest the older release accepts, because its parser refuses unknown image
keys and requires digest pins.

The log's object payload codecs can discard extra fields on decode, but still need the fields and
types their readers expect. Backup manifests and receipts in `libs/wire/` use strict versioned
schemas, so adding a field to an existing format can break a reader even when the database is
readable. Keep the backup and turn-input fixtures in the form their writers produced, so tests
exercise the bytes that cross a release boundary. The model gateway has its own versioned spend
file. It converts the older shapes it recognizes on startup and refuses an unsupported shape
independently of the server's database gate.
