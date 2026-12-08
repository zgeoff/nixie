# Releases and upgrades

A release of nixie ships container images, a model gateway binary, a release manifest and 2 npm
packages. CI builds the images and the gateway binary once, from the commit a passed push workflow
run on `main` tested, and the release only tags and attaches what that build stored. An upgrade is
the next start of nixie on a newer image: when migrations are pending, the writer copies the
database, runs them, and records the oldest release that can still read the result. A start of an
older release reads that record and refuses the database when it is too old, so a rollback either
opens data it understands or stops and names what to restore. nixie's pause uses the same record:
while nixie is paused, the database stays closed to every release that does not know the pause,
because such a release would run the work the pause holds.

```mermaid
flowchart LR
  push[push to main] --> images[images job: build, check, store by digest]
  push --> gateway[model gateway build]
  push --> tests[test jobs]
  gateway --> release
  images --> pack[pack the npm packages]
  images --> release[release job]
  tests --> release
  pack --> release
  release -->|first passed workflow run after the release PR merges| tag[version tag]
  tag --> tagimages[tag the stored images, attach the gateway]
  tagimages --> manifest[release.json]
  tagimages -->|or skipped, with no new tag| publish[publish to npm]
  pack --> publish
```

The release PR is the pull request that release-please keeps open with the next version and its
changelog. A person merges it, and the next passed push workflow run on `main` tags the release. The
Git tag names the merge commit, while the images and the gateway binary come from the commit that
workflow run tested, which is a later commit when a later push replaced the merge's waiting workflow
run. The oldest reader is the lowest schema version that a build must be able to write before it may
open the database. The reader gate is the raised oldest reader that a pause holds. A schema version
counts migrations: a build writes the version equal to the number of migrations it holds.

[The database](../core/database.md) owns migrations and the key store. [Deployment](deployment.md)
owns how a host runs the images, and the sandbox manifest that names each sandbox image.
[Backups](backups.md) owns restores, and [tasks](../core/tasks.md) owns the gate that holds a task
while nixie is paused.

## What a release ships

Every artifact a release ships carries one version: each image, the gateway binary, which a host
pins by its sha256, the schemas, `release.json` and both npm packages. `release.json` names every
image by its version tag and its digest. It and the release notes list the migrations since the
release before, and the config schema changes that can refuse a config the release before accepts,
when an earlier release published a schema to compare with. A deployment that pins an image by its
digest, as the shipped Compose recipe does, never runs a different image when a tag moves.

A pull request fails its breaking change check until its title marks the change with `!` before the
colon, when it changes the API contract other than its descriptions, summaries and examples, adds or
edits a migration file, or makes the config schema refuse a config that its base accepts.
release-please then lists the change under breaking changes, and before version 1.0 it turns that
change into a minor bump. [Deploy in milestones](../../runbooks/releasing.md#deploy-in-milestones)
says what a deployment checks before an upgrade.

## Images

The images job builds each image once per push to `main`, checks it, attests it, and stores it in
GHCR under the commit and by its digest. The release never builds an image. It tags the stored
digests with the version, so the image a host pulls is the one the tested commit built. Keep that
rule when you change the release jobs: a rebuild at release time would ship an image that no test
ran against.

The release tags the sandbox images first and the nixie image last. Renovate watches the nixie
image's tags, so it never proposes a nixie version whose sandbox images lack the tag. `release.json`
goes up after every image tag and after the schemas it points to, so a reader that finds it finds
everything it names. imp pulls the sandbox images with no credentials, and GHCR creates each package
private, so the release checks that each sandbox image pulls anonymously before it tags any image.

A release job that fails can leave the Git tag with some images untagged. Rerunning the failed jobs
of that workflow run finishes the release with the same digests, because the tagging refuses a
version tag that already names another digest, and leaves one already on its digest.
[Releasing](../../runbooks/releasing.md#repair-a-failed-release) gives the steps, including for a
sandbox image that is still private.

On a schedule or a dispatch, the images job rehearses image tagging in a registry that lives only
for the job, and the asset upload against a stand-in for `gh`, with no earlier release to compare
the schemas with.

## npm packages

The workspace keeps both npm packages at version 0.0.0, with exports that point at TypeScript
source, so a release PR bumps no version that `bun.lock` records. The pack job writes the version
into each package and packs a tarball with bun, because npm would publish the `catalog:` protocol
unresolved. The pack job holds no credential that can publish, so package code never runs beside
one. The publish job publishes the tarballs through npm's trusted publishing, and skips a version
npm already holds. Rerunning its failed jobs retries with the same tarballs, and the next passed
push workflow run retries with tarballs it packed from its own commit.

The Pulumi component runs a backup image as its backup job's default, and a deployment can name
another. The pack job writes the backup image of its own workflow run, by version tag and digest,
into the component's source before it builds.

The pack job runs on every push workflow run, after the checks and the images job and before the
release job can tag. A packaging failure therefore stops the workflow run before a Git tag exists.

## Upgrades

The writer migrates the database each time it starts, before any runner starts, so a start on a new
image is the whole upgrade. When migrations are pending on a database past schema version 0, the
writer first copies `nixie.db` with `VACUUM INTO` to `nixie-schema-<version>.db` in the data
directory. It keeps the copy it just took and the 2 other copies of the highest versions, and
removes the rest. A refused rollback names the copy whose file name gives the highest version the
older build writes, or a backup when no copy qualifies.

The copy holds `nixie.db` only. The key store takes no migrations, because a copy taken before a
migration would keep every key deleted after it, and restoring that copy would bring forgotten
records back. Keep the key store's schema fixed, as [forgetting](../core/forgetting.md) requires.

[The database](../core/database.md) owns how a migration is written and run. Each migration commits
with its own schema version, so a failed upgrade leaves the database at the last migration that
finished, and the release before can still open it when the version that release writes reaches the
stored oldest reader.

## The oldest reader

The build declares its oldest reader in the db library's schema. The writer stores it only when a
migration runs, capped at the version that migration reached, so raising the declared value takes
effect only through a new migration, and only up to that migration's version. To close the database
to the release before for a reason the schema doesn't show, such as a new kind of erasure that
release cannot finish, add a migration that changes nothing and raise the oldest reader to its
number.

A start whose build writes a version at or above the stored oldest reader opens the database. When
the stored version is at or past the build's, the start runs no migration, though the writer still
claims the database and sets the reader gate. A start whose build writes less refuses, and its error
names the copy to restore, or a backup when no copy is old enough.

Raise the oldest reader when the release before would break on the new schema or the new data:

- a migration drops, renames or rewrites what the release before reads or writes;
- a migration adds a constraint that an insert from the release before can fail, such as a
  `NOT NULL` column with no default, a `CHECK`, or a unique index on columns that release fills;
- new data asks for behaviour the release before lacks, even when the schema keeps its shape.

A release's notes step replays the new migrations and, unless the build raises the oldest reader
past the release before, fails on each statement that does more than add: tables, nullable or
defaulted columns, indexes, with a unique one only on added columns, triggers on new tables, and
backfills of new columns. That check reads only the schema, so the data rule in the list above stays
yours to keep. On `main`, the e2e lane starts the release before on data the build wrote, and passes
when that release's database reports ready, or when it refuses with the declared oldest reader.

## The reader gate

Pausing nixie raises the stored oldest reader to at least the version of the migration that added
the pause, so a release without the pause refuses to start. A spending pause raises it to at least
the version of the spending stop's migration, because a release before that migration can't read a
spending pause.

The gate saves the oldest reader it found when it closed, the open value, in a second column, and a
resume restores it. A pause sets the gate to the higher of the open value and its cause's version,
never from the gate before it, so it never sets the gate below the open value, and a pause whose
cause changes from spending to another cause can lower the gate. A migration that runs while the
gate is closed writes its new oldest reader to the open value and keeps the gate closed, so the
resume reopens the database to the migration's value.

Each pause record and each resume record commits in one write transaction with its gate change. A
log reset can empty the pause without a resume and leave the gate closed, so each writer start sets
the gate from the pause projection after the migrations run: it reopens the gate when no pause
stands, and closes it when one does.

## nixie's pause

A pause holds every task that has no exemption: no runner claims a step or an action of that task
until a resume. [Tasks](../core/tasks.md) owns the gate that applies the hold. The pause is a record
in the event log, and the pause projection holds at most one row: the cause, the recovery ID for a
restore, and the record that paused nixie. A pause has one of 3 causes:

- `owner`: the user paused nixie from the web client, or a person on the host ran `nixie pause`;
- `spending`: the spending stop tripped, as [spending](../policy/spending.md) describes;
- `restore`: nixie started on restored data, as [Recoveries](#recoveries) describes.

A pause of cause `owner` or `restore` writes a new paused record even when nixie is already paused,
so the new cause replaces the old one and the exemptions empty. A spending pause yields to any pause
that stands, so it never replaces a pause the user or a restore made. Clearing the spending stop
resumes nixie only when the pause's cause is still `spending`.

A resume from the web client or the host ends the pause whatever its cause, with one exception.
While the spending stop stands, every resume is refused, of nixie or of one task, so a resume never
restarts work that the stop would charge for. The web client's and the host's entry points refuse it
before they open the write transaction. A resume while nixie runs writes no resume record.

## Exemptions

When the user resumes one task while nixie is paused, nixie records an exemption for that task, and
the task gate lifts nixie's hold from that task, though another hold can still bar it. Every pause
record and every resume record that nixie writes empties the exemptions, so an exemption lasts only
for the pause it was made in. A second pause, including one that only changes the cause, holds the
exempt tasks again. An exemption needs a pause: nixie refuses to record one while nixie runs.

## Recoveries

A start on restored data installs a recovery before any runner starts. In one write transaction, it
records the recovery, pauses nixie with the cause `restore`, and sends the conversation a notice
when the conversation is live. The recovery record lists each task to check: a task that was running
at the backup, had a step started and not committed, or owns an uncancelled action with no outcome,
with the count of those actions. The user reads that list before resuming, because work in flight at
the backup may have reached the outside world already.

nixie installs each recovery ID once. A later start with the same pending restore writes no record,
even after a resume, so a restart never pauses nixie again for a restore the user has already
resumed from. The recoveries projection keeps every recovery after its pause ends, until a log
reset, and the latest one stays readable through `nixie recovery` and the web client. nixie refuses
a restore pause with no recovery ID, and a pause of any other cause that carries one.

## What an older release can still read

A rollback starts an older image on the data a newer one wrote. That start succeeds only when the
older build writes a schema version at or above the stored oldest reader. Then:

- the older release ignores tables and columns it doesn't know, and the release check kept the
  migrations it skipped to the additions listed under [The oldest reader](#the-oldest-reader);
- a release built after the unknown-key rule strips each config key its schema doesn't know, so a
  key that a newer release added never stops it from starting, as
  [the releasing runbook](../../runbooks/releasing.md#deploy-in-milestones) says for older releases;
- each nixie image carries its release's sandbox manifest, so a rollback to an older image on the
  default manifest path brings back that release's sandbox images too.

Data an older release writes can lack what the newer release expects, and the newer release repairs
only the old shapes it knows. For example, each start counts the turn records that the release
before wrote but left out of the spending totals. When you add data that a rollback can leave behind
in an old shape, make the next start of the newer release repair that shape, or raise the oldest
reader.
