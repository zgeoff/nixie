# The release pipeline

A nixie release is one version, cut from one commit on `main`, that publishes every nixie image to
GitHub Container Registry (GHCR). Each push to `main` builds the conversation, fetch, code, codex,
computer, render and backup images, the nixie image with the sandbox digests inside it, and the web
image, and stores them under the commit. Once every test of that push passes, release-please opens
or updates a release pull request from the Conventional Commits since the last release, and merging
it creates the `v<version>` tag and the GitHub release. The run that tags the release gives the
version tag to the images it stored, attaches the release assets and publishes the npm packages. It
builds no image again, so the images that carry the version are the ones that passed the tests.

A pull request that changes the API contract, adds a migration or changes the config schema in a way
that can refuse a released `config.yaml` fails until its title marks a breaking change with `!`. See
[Breaking changes](#breaking-changes). The end-to-end lane also starts the release before on the
data of the build, so a rollback of one release stays safe.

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
run the checks that `main` requires. The App's client ID is the repository variable
`RELEASE_APP_ID`, and its private key is the secret `RELEASE_APP_PRIVATE_KEY` of the `release`
environment.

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
- Add a browser image to the browser check in `scripts/images/check-browser-image.ts`, so the
  `images` job in `main.yml` starts its browser and draws CJK and Thai text.
- Pin each apt package to an exact version.
- Add the image to `scripts/images/image-size-budgets.ts`, at its compressed size plus 15%. The size
  check sums the config and layers in the image's registry manifest.

## The main run and the release jobs

`main.yml` runs on every push to `main`, each day and on a manual dispatch. `pick-tests` and the
shared `checks` job go first. The slow tests follow, and `pick-tests` skips each one whose files the
push leaves alone, except `images` and `model-gateway`, which always run so that every passed run
has the artefacts a release ships. [`.github/ci.yml`](../../../.github/ci.yml) lists each slow test
and the paths that start it. Pushes share one concurrency group that never cancels a run in
progress, so a release is never cut off halfway. A third push replaces the run that is waiting, so
two quick merges can share one run.

Before the release, the `images` job stores the images. It builds the nine images, each by digest,
in the order the nixie image needs. The conversation, fetch, code, codex, computer, render, backup
and web images come first. The sandbox manifest, written from the sandbox digests, goes into the
build context, and the nixie image builds last. The backup image downloads restic at the version its
package pins and refuses a download whose checksum differs from the pinned one. The codex image
downloads the Codex CLI the same way, and `codexVersion` in `guests/codex/src/codex-version.ts`
equals the version in its Dockerfile. When you change that version, also change the checksum, and
rerun the app-server spike's script before the pull request merges. On a push, the job pushes to
GHCR, attests each image and tags it `sha-<commit>`. On any other run it pushes to a registry that
lives only for the job and rehearses the later stages there.

Each release job runs only on a push, after every test job passed or was skipped:

```mermaid
flowchart LR
  tests[checks, slow tests, images and pack] --> release[release-please]
  release --> assets[release-assets]
  assets --> images[release-images]
  images --> publish[publish]
```

1. **release-please.** The shared `release` job opens or updates the release pull request, and
   merges it once its checks pass. It reports a release only in a passed run that holds the merge of
   that pull request, and `release-assets` and `release-images` run only then.
2. **`pack`.** `pack` is a test job that runs on every push run, so a packaging failure stops the
   run before `release-please` tags anything. It reads the version in the tested commit's release
   manifest and, in a job with no credentials, packs the
   [Pulumi component](kubernetes.md#the-pulumi-component) and the API contract at that version. It
   writes the backup image's tag and digest into the component as its backup job's default, and
   outputs each tarball's folder, name, version, file and sha256.
3. **`release-assets`.** `model-gateway` builds the gateway binary in a job with no credentials,
   writes a `SHA256SUMS` that lists it, and outputs the sha256 of `SHA256SUMS`. `release-assets`
   calls the shared
   [`release-assets.yml`](https://github.com/zgeoff/tools/blob/main/docs/architecture/release-assets.md)
   workflow, which checks `SHA256SUMS` against that sha256 and the binary against `SHA256SUMS`, then
   attaches the binary and `SHA256SUMS` to the release and attests the binary. It attaches only when
   release-please's tag for this release points at the run's own commit. The tag names the release
   pull request's merge commit, so when the merge commit's own run failed and a later push's run
   tagged the release, the job warns and attaches nothing, and that release ships without the
   binary. No workflow attaches it later. The job never replaces an asset the release holds.
4. **`release-images`.** The job pulls each sandbox image with no credentials, as impd does, and
   fails while a sandbox package is private. It adds the migration list, the config schema result
   and every image digest to the GitHub release, then gives the version tag to each stored digest:
   the sandbox images first, then the backup image, web, then nixie. It uploads the committed
   `config.schema.json` and `definitions-manifest.schema.json`, then builds and uploads
   `release.json`, skipping each one the release already holds. `release.json` goes last, after
   `release-assets` and the tag stage, so a reader that finds it finds every image under its version
   tag, and the gateway binary whenever `release-assets` attached it.
5. **`publish`.** `publish` calls the shared `npm-publish.yml` workflow on every passed push run. It
   runs in the `release` environment, checks each tarball's sha256, and publishes the tarballs to
   npm with provenance. It installs nothing, and skips a version that npm holds already.

The nixie image needs the sandbox digests, so the sandbox images go first. A failed nixie build
stops the run before the release jobs start, so no release tags a web image that calls an API no
tagged image serves. The tag stage comes after the notes, every image and the gateway binary exist,
and before `release.json` and the npm packages, because Renovate and every other reader find a
release by its tag. A failure after the release is tagged leaves untagged digests that nothing pins,
and re-running the failed jobs of that run resumes from the job that failed with the digests the
`images` job recorded.

The tag stage copies each digest's manifest to the tag byte for byte, so the tag names the digest
the build pushed. It refuses before it tags anything when a repository already gives the version to
another digest, because a deployment may pin that tag. A tag already on its own digest stays as it
is, so a re-run finishes a partly tagged release.

The release jobs share one concurrency group that keeps every waiting job, so two runs never release
at once. The `release`, `release-assets`, `release-images` and `publish` jobs run in the `release`
environment, which only `main` may deploy to. The shared release-please job in zgeoff/tools tags a
merge commit of the release pull request only when that commit is the run's commit or an ancestor of
it, so a tag never names a commit newer than the one the run tested.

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
2. its build step in the `images` job of `main.yml`, whose `id` is the key, with its attest step and
   its size check;
3. the harness record or part declaration that uses it;
4. a row in the [sandbox sizes](../connectors/sandboxes.md#sizes), when its role has none.

A unit test reads `main.yml` and fails when a key has no build step in the `images` job, or when a
step builds another repository or Dockerfile than the key's record. The scripts that gather the
manifest read the tuple, so no workflow step or script names a key. The manifest step fails on a
missing or an extra key, so a run that lacks a key's build stops before the nixie image is built.

## The release contract

A deployment of the server images reads two assets of the GitHub release and takes nothing else from
nixie: no copy of a file from the repo, and no parse of the release notes. Each release publishes
both, and their shape is a contract that changes only in step with the readers. A host that runs the
model gateway outside a container reads one more asset, `model-gateway-linux-x64`, the gateway's
binary, which the host pins by its sha256. The release also holds `SHA256SUMS`, which lists that
sha256, and a provenance attestation for the binary.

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

The release uploads the assets after the tag stage because a deployment that finds `release.json`
pins the images it lists, so every image must carry its version tag first. The release notes keep
the same facts for a person, and a reader that parses them is outside the contract.

## Build settings and publishing

Every build runs Docker Buildx with its own provenance and SBOM attestations off. Buildx would
otherwise wrap the image in an index, and a single image manifest keeps one digest per image for
impd, Renovate and the attestation subject.

The `images` job pushes with its own token, granted package write and no broader scope, so each
package links to the repository and its page shows the source. GHCR creates each package private on
its first push. Set the sandbox packages public once in their package settings, because impd pulls
without credentials, and the `release-images` job fails until they are. The nixie, web and backup
packages stay private until you set them public.

On a run that is not a push, the `images` job rehearses the release stages against a registry that
lives only for the job. It builds all 9 images, writes the sandbox manifest, checks that the backup
image runs the pinned restic, runs the job's restic tests against that binary, checks that the nixie
image carries it, pulls the sandbox images with no credentials, and tags every image twice to prove
the tag stage keeps each digest and repeats safely. It then builds `release.json` from those
digests, as the release does, and checks that each image it names resolves its tag to its digest. It
runs the upload script against a stand-in for the GitHub CLI, which proves the schema goes up before
`release.json` and that a failed schema upload stops the run before `release.json` goes out. A
broken Dockerfile or release script therefore fails the run that changes it, never a release. A
dispatch on a branch runs the rehearsal, because its event is not a push.

The release publishes 2 workspace packages to npm: the Pulumi component, which a deployment's Pulumi
program installs, and the API contract, from which a client such as a separate web app builds a
typed oRPC client. The workspace keeps each package at version 0.0.0, so a release pull request
changes no version that the lockfile records. The workspace consumes each package as TypeScript
source, and Node refuses TypeScript inside `node_modules`, so the pack builds an ES module and its
declarations and points the package's exports at them, which leaves out every other entry, such as
`./test-utils`. It writes the release's version into the package for the pack, and Bun packs it,
because Bun turns each `catalog:` version into the version it pins. The pack refuses a build that
imports a module the package does not declare as a dependency, so the contract never reaches a
server-only package or a Bun or Node built-in.

npm publishes each tarball through trusted publishing, which ties the package to `main.yml` and its
`release` environment by the job's own OIDC token, so the repo holds no npm token. The publish job
runs `npm publish` on the tarball with `--ignore-scripts`, so no package code runs beside the token.
npm sets up a trusted publisher only on a package that exists, so the publish of a package that npm
does not hold fails until someone creates it, and
[Releasing](../../runbooks/releasing.md#set-up-a-new-npm-package) holds the steps that create it.

Before the publish job sees a tarball, the pack script checks that the tarball holds the release's
version and no `catalog:` or `workspace:` version, no TypeScript source, and no import of a module
the package does not declare. Every relative import in a declaration file carries a `.js` extension,
so Node's strictest module resolution finds it. For the Kubernetes component, the script also checks
that the build carries the backup image it was given. Every passed push run packs the release
manifest's version and the shared publish skips what npm holds, so the next push retries a publish
that failed.

## Attestations

The `images` job attests each image's build provenance on a push, as soon as its push returns a
digest, with the repository as the subject name and the attestation pushed beside the image. The
attestation is a Sigstore bundle signed through the workflow's OIDC token, so no signing key exists
to store or rotate. It records the repository, the workflow file, the commit and the run that built
the digest, and `gh attestation verify oci://<image>@<digest> --repo <owner>/nixie` checks one.
Nothing verifies an attestation at deploy yet.

## Breaking changes

The shared `breaking-change` workflow compares each pull request with its base. It prints the API
contract with no descriptions, summaries or examples, and the checksum of each migration, once in
the pull request's tree and once in a checkout of the base. The pull request fails when the two
outputs differ and its title lacks `!` before the colon. An edit of an existing migration changes
its checksum, so it counts as a change. Each pull request answers only for its own change, because
the workflow compares it with its base. The squash merge makes the title the commit header, and
release-please lists the commit under the changelog's breaking changes. The workflow runs again when
a title is edited, as does the `config-schema` job beside it; see
[Clear a failed config schema check](../../runbooks/releasing.md#clear-a-failed-config-schema-check).

The contract's output is the committed `libs/contract/openapi.json`, which the contract's own test
keeps equal to the contract, so every release tag holds the document of its own contract. Every
change to a tool's wording passes, and every other change to the contract or the migrations needs
the marker.

The `config-schema` job of the same workflow runs the config schema check, which lists each change
between two copies of `config.schema.json` that can refuse a `config.yaml` the older copy accepts: a
removed or newly required key, a narrower type, bound or value list, or a new pattern. A change it
cannot prove harmless counts as breaking, so the list can hold a false alarm but never misses a
break. A changed pattern counts as breaking unless it keeps the older pattern's literal prefix,
opens the one character class after that prefix to `.`, and leaves a `*` repeat as `*`, and that
class can never match a line terminator. Any change to a schema that uses `$ref` counts as breaking,
because the check compares each subschema only where it sits. The check compares the choices of a
`oneOf` one by one only when a required string tag, such as a model profile's `harness`, keeps them
apart. It counts any other `oneOf` change as breaking.

The config schema check compares with the copy on the pull request's base, so each pull request
answers only for the change it adds. It reads the title from the run's event, and the workflow runs
on a title edit, so adding the `!` to a title clears the failed check. The release job compares with
the copy the last release tag holds, adds the list to the GitHub release, and carries it in
`release.json`, so a break that merged with its marker never blocks the release.

For the release notes, the release also runs the migration check against the release before. It
installs the last release's own tree and has it report its migration names and the schema they
build. It then runs the released migrations of the build on a scratch database, and lists each
table, index or trigger they build differently, and each statement of a migration added since the
release that the release before cannot read. The list goes into the GitHub release as each added
migration with its schema version, and whether the release before reads the schema it leaves.
