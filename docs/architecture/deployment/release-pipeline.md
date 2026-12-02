# The release pipeline

A nixie release is one version, cut from one commit on `main`, that publishes every nixie image to
GitHub Container Registry (GHCR). release-please opens a release pull request from the Conventional
Commits since the last release, and merging it creates the `v<version>` tag and the GitHub release.
The release workflow then builds the conversation, fetch, code, codex, computer, render and backup
images, the nixie image with the sandbox digests inside it, and the web image, in that order. Each
image gets a build provenance attestation as it is pushed, and the version tag reaches every image
only after all of them exist. The release then publishes `release.json` and `config.schema.json`,
the contract a deployment reads in place of nixie's tree.

Pull-request CI runs the [compatibility checks](#compatibility-checks), which keep a rollback of one
release safe:

- the oRPC contract only grows;
- each migration keeps the schema readable by the release before;
- the release before starts on the data that the pull request's build wrote;
- a config schema change that can refuse a released `config.yaml` fails, unless the pull request
  title marks it breaking.

[The server](server.md) covers how nixie reads the sandbox manifest that the pipeline writes into
the nixie image, and [the database](../core/database.md#migrations) covers migrations and the oldest
reader. [Releasing](../../runbooks/releasing.md) holds the steps the pipeline leaves to you.

## Images and versions

Each image builds for `linux/amd64` only, from the Dockerfile in the package it ships, and lives in
one flat GHCR namespace: `nixie` for the server and `nixie-<image>` for the conversation, fetch,
code, codex, computer, render, backup and web images. One release-please component at the repository
root versions the whole repo, so one version covers every image. Conventional Commits drive the bump
under Semantic Versioning, the first release is `0.1.0`, and before 1.0 a breaking change bumps the
minor version. The release pull request bumps the version in the server's source as well as in the
manifest, so the server knows the release it runs without reading a tag.

Each image gets the tag `<version>` without the `v`, such as `nixie:0.4.0`, and no image gets
`latest`, because every consumer pins a digest and a moving tag would invite an unpinned pull.
Renovate updates each Dockerfile's base image digest and the third-party action pins in the
workflows by pull request, through the shared config that `renovate.json` extends. Repo-sync updates
the pins of the shared workflows.

release-please runs with a GitHub App installation token rather than the workflow's own token. A
pull request that the workflow token opens runs no workflow, so the release pull request would never
run the checks that `main` requires.

### Writing an image

Follow these rules when you write an image, because each image's size costs disk and pull time at
every rollout:

- Start from the `-slim` variant of the base, such as `oven/bun:<version>-slim`, and add only the
  packages the image runs.
- Install a browser's system libraries by name, from the `chromium` and `tools` lists for the base
  distro in Playwright's `lib/coreBundle.js`, at the version the image pins. Do not take the list
  from `playwright install-deps --dry-run`, which prints only the packages missing on the machine
  that runs it, with their dependencies. Never run `playwright install --with-deps`, because it adds
  a software renderer that Chromium does not use.
- Keep Mesa out of the image. Even a library list by name pulls Mesa and LLVM in through `libgbm1`
  (and through `xvfb`, where the image has one). In the `RUN` that installs the libraries, purge
  those packages right after apt installs them:
  `dpkg --purge --force-depends libglx-mesa0 libgl1-mesa-dri mesa-libgallium libllvm19 libz3-4`.
  Chromium paints with its own SwiftShader, so it never loads them. `--force-depends` is required,
  because `libgbm1` still depends on them.
- Install one browser at most. Pass `--no-shell` when the image runs headed Chromium, and install
  only the headless shell when the image never opens a window.
- Delete a package cache, an installer or a build tool in the same `RUN` that adds it. A later layer
  that deletes a file hides it and still ships it.
- Remove files that the base image added by building in two stages: delete them in the first stage,
  and copy that stage whole into one layer of the final image. A delete in the final image would not
  help, because the base's own layers still ship them.
- Add a browser image to the browser check in `scripts/images/check-browser-image.ts`, so the Images
  workflow starts its browser and draws CJK and Thai text.
- Pin each apt package to an exact version.
- Add the image to `scripts/images/image-size-budgets.ts`, at its compressed size plus 15%. The size
  check sums the config and layers in the image's registry manifest.

## The release workflow

The release workflow runs on every push to `main`, in a concurrency group that never cancels a
release in progress. When release-please reports a new release, the workflow checks out the release
commit and runs one job per stage, each after the stage before it succeeds:

```mermaid
flowchart LR
  rp[release-please] --> conv[conversation image]
    rp --> fetch[fetch image]
  rp --> code[code image]
  rp --> codex[codex image]
  rp --> computer[computer image]
  rp --> render[render image]
  rp --> backup[backup image]

  conv --> nixie[nixie image]
  fetch --> nixie
  code --> nixie
  codex --> nixie
  computer --> nixie
  render --> nixie
    nixie --> web[web image]
  web --> notes[release notes]
  backup --> notes
  notes --> pulls[check pulls]
  pulls --> tag[tag]
  tag --> assets[assets]
  assets --> npm[npm packages]
```

1. **Sandbox and backup images.** The conversation, fetch, code, codex, computer, render and backup
   images build in parallel, and each pushes by digest only. The backup image downloads restic at
   the version its package pins and refuses a download whose checksum differs from the pinned one.
   The codex image downloads the Codex CLI the same way, and `codexVersion` in
   `guests/codex/src/codex-version.ts` equals the version in its Dockerfile. When you change that
   version, also change the checksum, and rerun the app-server spike's script before the pull
   request merges.
2. **The nixie image.** The workflow builds the sandbox manifest from the stage 1 digests, writes it
   into the build context, then builds and pushes the nixie image by digest.
3. **The web image.** The web image builds and pushes by digest.
4. **Notes.** The workflow adds the migration list, the config schema result and every image digest
   to the GitHub release.
5. **Check pulls.** The workflow pulls each sandbox image with no credentials, as impd does, and
   fails while a sandbox package is private.
6. **Tag.** The workflow gives the version tag to each image's digest: the sandbox images first,
   then the backup image, web, then nixie.
7. **Assets.** The workflow uploads the committed `config.schema.json` and
   `definitions-manifest.schema.json` to the GitHub release, then builds and uploads `release.json`,
   replacing the assets of an earlier attempt. `release.json` goes last, so a reader that finds it
   finds the schema it points to.
8. **npm packages.** The workflow publishes the
   [Pulumi component](kubernetes.md#the-pulumi-component) and the API contract to npm at the
   release's version, each in its own job, with npm's provenance. It skips a version that npm holds
   already, and a package that npm does not hold yet. The publish writes the backup image's tag and
   digest into the component as its backup job's default.

The nixie image needs the sandbox digests, so the sandbox images go first. A failed nixie build
stops the release before a web image exists that calls an API no image serves. The tag stage comes
after the notes and every image exist, and before the assets and the npm packages, because Renovate
and every other reader find a release by its tag. A failure before the tag stage leaves untagged
digests that nothing pins, and re-running the failed jobs resumes from the stage that failed with
the digests the earlier stages recorded.

The tag stage copies each digest's manifest to the tag byte for byte, so the tag names the digest
the build pushed. It refuses before it tags anything when a repository already gives the version to
another digest, because a deployment may pin that tag. A tag already on its own digest stays as it
is, so a re-run finishes a partly tagged release. A manual run of the workflow starts on a release
tag, because each attestation names the commit of the run that made it. The manual run rebuilds the
release from that commit and refuses a version that any image already carries.

The sandbox manifest maps each image key to its image by digest, and no commit holds it. A committed
manifest would need a second commit after the images exist, so the nixie image would come from a
different commit than its sandbox images.

### Image keys

The tuple `sandboxImageKeys` in the sandbox module holds one key per sandbox image, and
`sandboxImageRecords` gives each key its registry package and Dockerfile. Three outputs hold a field
per key, each built by `buildImageShape` from the tuple, so no schema writes a key out:

| Output                                        | Keys     | Each value                                          |
| --------------------------------------------- | -------- | --------------------------------------------------- |
| the sandbox manifest, in the nixie image      | optional | `<registry>/<repository>@sha256:<digest>`           |
| `nixie sandbox-manifest`                      | optional | `{ name, ref }`, with no other field                |
| `sandboxImages` in `release.json`, `format` 1 | required | `<registry>/<repository>:<version>@sha256:<digest>` |

At start, nixie adds only the images that it needs: one for the harness of each configured profile
(the profile each model role resolves to, and each profile a selectable model names), and one for
each key that a part declaration names. A part that picks its image itself declares the key in
`images`, as the web fetch declares `fetch`. A part whose image comes from a harness record declares
none, because the profile's harness covers it. nixie refuses to start, before any part starts, when
the manifest lacks one of them, and the refusal names each missing image and what needs it.

A pull request that adds an image holds:

1. the Dockerfile, the key and its record;
2. its job in the release workflow, listed in the `needs` of the `sandbox-manifest` job;
3. its build step in the Images workflow, whose `id` is the key;
4. the harness record or part declaration that uses it;
5. a row in the [sandbox sizes](../connectors/sandboxes.md#sizes), when its role has none.

A unit test reads both workflows and fails when a key has no release job or no Images step, or when
a job or step builds another image or Dockerfile than the key's record. The scripts that gather the
manifest read the tuple, so no workflow step or script names a key. The `sandbox-manifest` job fails
on a missing or an extra key, so a release that lacks a key's job stops before the nixie image is
built.

## The release contract

A deployment of the server images reads two assets of the GitHub release and takes nothing else from
nixie: no copy of a file from the repo, and no parse of the release notes. Each release publishes
both, and their shape is a contract that changes only in step with the readers. A host that runs the
model gateway outside a container reads one more asset, `model-gateway-linux-x64`, the gateway's
binary, which the host pins by its sha256.

- **`release.json`** holds the version, its tag and its commit; the server, web and backup images
  and the sandbox images, each by version tag and digest; the migrations the release adds since the
  release before, and whether that release reads the schema they leave; and the config schema
  result. Its `format` rises only on a change that a reader of the format before would misread, so
  an added field leaves it as it is.
- **`config.schema.json`** is the JSON Schema of `config.yaml`, which a deployment checks its
  configuration against before it rolls out. The server's configuration schema generates it, and a
  test fails when the committed file differs, so every release tag holds the schema of its own
  build. It describes what a release build accepts, so it refuses the test sandbox, and a test
  checks that it agrees with the release build's own validator. It covers every rule on a single key
  and leaves out the rules that span keys, such as a role that points at a missing profile, which
  nixie refuses at start. Its time zones are the canonical names, so it refuses an alias that nixie
  reads and never passes a zone that nixie refuses.

A definitions repo, not a deployment, reads `definitions-manifest.schema.json`, the JSON Schema of
its `nixie.yaml`, which [the definitions format](../core/definitions.md#the-definitions-format)
covers.

The assets stage runs after the tag stage because a deployment that finds `release.json` pins the
images it lists, so every image must carry its version tag first. The release notes keep the same
facts for a person, and a reader that parses them is outside the contract.

## Build settings and publishing

Every build runs Docker Buildx with its own provenance and SBOM attestations off. Buildx would
otherwise wrap the image in an index, and a single image manifest keeps one digest per image for
impd, Renovate and the attestation subject.

The workflow pushes with its own token, granted package write and no broader scope, so each package
links to the repository and its page shows the source. GHCR creates each package private on its
first push. The sandbox packages must then be set public once in their package settings, because
impd pulls without credentials, and the check-pulls stage fails the release until they are. The
nixie, web and backup packages stay private until you set them public.

The Images workflow rehearses the image stages against a registry that lives only for the job. It
runs on each push to main, and on each pull request that changes a file the images or the stages
read. It builds all 9 images, writes the sandbox manifest, checks that the backup image runs the
pinned restic, runs the job's restic tests against that binary, checks that the nixie image carries
it, pulls the sandbox images with no credentials, and tags every image twice to prove the tag stage
keeps each digest and repeats safely. It then builds `release.json` from those digests, as the
assets stage does, and checks that each image it names resolves its tag to its digest. It runs the
upload script against a stand-in for the GitHub CLI, which proves the schema goes up before
`release.json` and that a failed schema upload stops the run before `release.json` goes out. A
broken Dockerfile or release script therefore fails the pull request, never a release.

The release publishes 2 workspace packages to npm: the Pulumi component, which a deployment's Pulumi
program installs, and the API contract, from which a client such as a separate web app builds a
typed oRPC client. The workspace keeps each package at version 0.0.0, so a release pull request
changes no version that the lockfile records. The workspace consumes each package as TypeScript
source, and Node refuses TypeScript inside `node_modules`, so the publish builds an ES module and
its declarations and points the package's exports at them, which leaves out every other entry, such
as `./test-utils`. It writes the release's version into the package for the pack, and Bun packs it,
because Bun turns each `catalog:` version into the version it pins. The publish refuses a build that
imports a module the package does not declare as a dependency, so the contract never reaches a
server-only package or a Bun or Node built-in.

npm publishes each tarball through trusted publishing, which ties the package to the release
workflow by the workflow's own token, so the repo holds no npm token. npm sets up a trusted
publisher only on a package that exists, so the publish of a package that npm does not hold passes
with a warning, and [Releasing](../../runbooks/releasing.md#set-up-a-new-npm-package) holds the
steps that create it.

The npm packages workflow rehearses the publish of each package on each push to main, and on each
pull request that changes a file a package or the publish reads. It packs the package, checks that
the tarball holds no workspace version and no TypeScript source, imports the installed tarball in
Node, and typechecks a program that uses it under TypeScript's strictest module resolution. The
contract's program builds an oRPC client and expects an error on a route the contract lacks, which
proves the client's type comes from the contract. The workflow runs npm's publish as a dry run, then
runs the release path against a stand-in for npm. The stand-in proves that a package npm does not
hold and a version npm holds publish nothing, and that an absent version publishes with provenance.
For the Kubernetes component, the stand-in run proves that the published build carries the backup
image it was given, and that the publish restores the component's source.

## Attestations

The release workflow attests each image's build provenance as soon as its push returns a digest,
with the repository as the subject name and the attestation pushed beside the image. The attestation
is a Sigstore bundle signed through the workflow's OIDC token, so no signing key exists to store or
rotate. It records the repository, the workflow file, the commit and the run that built the digest,
and `gh attestation verify oci://<image>@<digest> --repo <owner>/nixie` checks one. Nothing verifies
an attestation at deploy yet.

## Compatibility checks

Pull-request CI compares the contract and the migrations of each pull request with the last release,
the newest `v*` tag reachable from its base. Before the first release, CI skips the contract check,
and the migration check lists every migration and refuses none. A pull request that changes neither
the contract nor the database library skips both checks, and each push to main checks the pushed
commit against the newest `v*` tag reachable from it.

The contract check generates an OpenAPI document from the oRPC contract and diffs it with oasdiff
against the copy the release tag holds. The repo commits that document beside the contract, and a
test fails when the two differ, so every release tag holds the document of its own contract. oasdiff
fails on a removed procedure, a removed or retyped output field, a new required input field or a
narrowed input type. A procedure that the last release marks deprecated may go, because the release
that marked it stopped calling it.

A planned break passes the contract check when `libs/contract/accepted-breaks.txt` names it. A break
belongs there only when its Linear issue plans it and says why a client of the last release still
works against the new contract. A new value in a response enum is the common case. The check accepts
an error only when one line ends with its method, its path and the whole message oasdiff prints for
it, exactly and in the same case, so one line accepts one break and every other break in the same
pull request still fails. The check matches the lines itself, because oasdiff's own list of ignored
errors ignores case, and a line for `self_note` would then accept `SELF_NOTE` too. A line copies the
message from the failed check and starts with the Linear issue that plans the break:

```text
GEO-556: POST /approvals/listItems added the new `self_note` enum value to the `items/body/memory/reason` response property for the response status `200`
```

The pull request that makes the break adds its line, so the review sees both. A line stops matching
once a release ships the break, because the check then compares against that release, and the first
pull request after that release deletes it. An extensible enum would accept every later value too,
so the contract keeps each enum closed and lists each planned value. The compatibility workflow runs
a rehearsal on two small documents, which proves that a listed break passes and that an unlisted
break beside it fails.

The migration check installs the last release's own tree and has it report its migration names and
the schema they build. It then runs the released migrations of the pull request's build on a scratch
database, and fails when they build any table, index or trigger differently, or when the build
renames, removes or reorders a released migration. An edited released migration would leave a new
database with a schema that no upgraded database holds.

The check then records each statement of every migration added since the release. A build that keeps
the schema readable by the release before adds only what an insert from that release still
satisfies: a new table, a non-unique index, and a column that has a default or allows null and holds
no check. A unique index, a constrained column or a trigger passes only on a table the same release
creates, because the release before never writes to it. Its log reset drops every trigger the schema
holds and creates each one again, so a new trigger never blocks the reset. A unique index also
passes on columns the same release adds without a default, and an update passes when it sets only
such columns, because the release before leaves them null and a unique index admits any number of
nulls. That update is how a migration backfills a column it adds. A read passes too, because it
changes nothing. The check fails on any other statement. A build declares that it breaks readability
by raising its oldest reader past the last release's schema version, and the check then allows every
statement.

The release notes stage runs the same check against the release before, and adds its result to the
GitHub release: each added migration with its schema version, and whether the release before reads
the schema it leaves. The list comes from the code, so it holds every migration whatever the commit
messages say.

The rollback check proves that the release before starts on data the pull request's build wrote. It
starts the build on a fresh data directory, with the scripted model of the end-to-end suite, and
waits until the build reports its database part ready. It stops the build with `SIGTERM` and needs a
clean exit. It then starts the release before, the newest `v*` tag merged into `HEAD` other than a
tag on `HEAD` itself, on the same data directory and config. Two more cases seed memory items or
budget records between the two starts. In each case the check fails when that release does not
start. A release that refuses a schema past the build's oldest reader counts as a declared break,
and the check passes it. The check runs in the end-to-end lane, so pull-request CI runs it on every
pull request and on every push to `main`.

The config schema check lists each change between two copies of `config.schema.json` that can refuse
a `config.yaml` the older copy accepts: a removed or newly required key, a narrower type, bound or
value list, or a new pattern. A change it cannot prove harmless counts as breaking, so the list can
hold a false alarm but never misses a break. A changed pattern counts as breaking unless it keeps
the older pattern's literal prefix, opens the one character class after that prefix to `.`, and
leaves a `*` repeat as `*`, and that class can never match a line terminator. Any change to a schema
that uses `$ref` counts as breaking, because the check compares each subschema only where it sits.
The check compares the choices of a `oneOf` one by one only when a required string tag, such as a
model profile's `harness`, keeps them apart. It counts any other `oneOf` change as breaking.

On a pull request, the config schema check compares with the copy on the pull request's base, so
each pull request answers only for the change it adds. A pull request with a breaking change fails
until its title marks a breaking change with `!`, because the squash merge makes the title the
commit header, and release-please then lists the commit under the changelog's breaking changes. A
title edit runs the check again. The release notes stage compares with the copy the last release tag
holds, adds the list to the GitHub release, and carries it in `release.json`, so a break that merged
with its marker never blocks the release.
