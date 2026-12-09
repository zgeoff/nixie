# Releases and upgrades

CI tags the server and web client images from the tested commit with the release version. The
database keeps its own schema version and records a minimum reader version. When the user rolls
back, the older build must be able to read the configuration and the files it shares with other
programs.

The schema version is the number of migrations applied to the database. A build can migrate up to
the number of migrations it ships. The reader gate is the minimum schema version a build must be
able to write to start without migrating.

Before changing release publishing, trace each affected artifact from build to publication. For
changes to upgrades, configuration or shared formats, check what the previous release accepts and
what the rollback test covers.

See how the user [runs a release](deployment.md) and [restores the SQLite files](backups.md). For
details on those files, see [the database](../core/database.md).

## Release artifacts

```mermaid
flowchart LR
    Commit[Tested commit] --> Images[Container images]
    Commit --> Gateway[Model gateway binary]
    Gateway --> Assets[GitHub release assets]
    PackCommit[Tested commit] --> Packages[npm tarballs]
    Packages --> Publish[npm publish]
```

CI publishes images, the gateway binary and npm tarballs built in the same run. The publisher
refuses to tag an image if the version tag points to a different digest. It tags the sandbox images
before the server so a tool watching the server tag can find the matching guests. The server
includes a manifest with the guests' image digests. The release build rejects a server bundle that
contains a known test-build identifier.

On the tagged commit, CI attaches the deployment config schema, definitions manifest and rules
schemas, and Linux x64 model gateway binary to the GitHub release. It verifies the downloaded binary
against the build job's checksum. It uploads the release manifest after tagging the images and
attaching the schemas. In the release manifest, the publisher records the version tag and digest of
the server, web, backup and sandbox images from the tested commit. The release manifest includes the
migration and config summaries.

CI publishes the API contract and Pulumi Kubernetes component to npm when the version tag points to
the packed commit. The component defaults to the backup image that CI pins when it packs the
component.

## Database upgrades and rollback

The writer takes a local copy of the main database before upgrading an existing schema. It commits
the schema version and reader gate with the migration, so a failed migration leaves the database at
its last committed version. A build skips migrations if it writes the stored schema version or an
earlier one. A build below the reader gate refuses to start and uses local copy filenames to suggest
the highest version at or below its own. If the build finds no such copy, it directs the user to
restore a backup.

Keep released migrations in order and intact. The release check uses the previous release tag when
comparing migration names and schema. If the previous release meets the build's `oldestReader`
minimum, the check applies an allowlist to new migration statements. A required column without a
default or a unique index over an existing column can break an older writer even if its reads work.
Raise `oldestReader` in the build schema when a change breaks how an older build reads or writes the
data. The pull request check requires a breaking-change marker if the diff removes a line from the
migration checksums or from the API contract after the check strips its documentation. The database
checks the stored gate when no migrations are pending.

The end-to-end rollback check starts a build of the previous release tag on data written by the
current build. To pass the check by starting the server, the build must also open the database and
report it ready. The check accepts a schema refusal that reports the current build's minimum reader
version and a lower write version. When the previous release can read the schema, the rollback tests
check startup with seeded memory versions and budget entries.

While paused, nixie keeps out releases that cannot honor the pause. A spending pause requires a
build that supports the spending stop tables. Keep the raised gate in force through migrations while
nixie is paused. When nixie resumes, restore the minimum reader version that the migrations set.
After migrations, the log writer adjusts the gate to match the stored pause. If a log reset cleared
the pause, the writer can reopen the gate on startup.

## Configuration and shared formats

The server can warn about unknown deployment config keys and start after dropping them from the
parsed config. The server refuses to start if the YAML is invalid or a known key has an invalid
value. For editor validation, use the strict published config schema. Put `!` in the pull request
title when the comparison with the base config schema finds a break, such as a newly required key or
a value the schema no longer accepts. When you roll back, use a sandbox manifest with image keys the
older release recognizes and image references pinned by digest.

When the log decodes an object payload, it can discard extra fields. Keep the fields and types that
readers expect. Adding a field to an existing backup manifest or receipt format can break a reader
even when the database is readable, because those formats have strict versioned schemas. Keep the
backup and turn-input fixtures in the form their writers produced, so tests exercise the bytes that
cross a release boundary. The model gateway has its own versioned spend file. When the gateway
starts, it converts the older file formats it recognizes and rejects unsupported formats, regardless
of the server's reader gate.
