# Releasing

The [release pipeline](../architecture/deployment/release-pipeline.md) merges the release pull
request that release-please keeps open on `main`, and the first passed run that holds the merge tags
the release. These are the steps it leaves to you: the release App it runs with, watching a release,
clearing a failed config schema check, the package visibility that GHCR sets on a first publish, the
npm package that trusted publishing needs, repairs after a run, and deploying in milestones.

## Set up the release App and environment

`main.yml` mints its release-please token from a GitHub App, because a pull request that the
workflow's own token opens runs no checks. Do this once, before the first push to `main` that should
open a release pull request.

1. Create a GitHub App with repository permissions Contents read and write and Pull requests read
   and write, and no webhook.
2. Install it on the nixie repository only.
3. Create the environment `release` in the repository settings, with a deployment rule that allows
   only the `main` branch. The `release`, `release-assets`, `release-images` and `publish` jobs run
   in it.
4. Store the App's client ID as a repository variable, and a private key as a secret of the
   `release` environment, so only a run on `main` can read the key. The client ID goes in a variable
   because a workflow cannot read it from a secret when it passes the value to the shared job:

   ```bash
   gh variable set RELEASE_APP_ID --repo <owner>/nixie --body <client_id>
   gh secret set RELEASE_APP_PRIVATE_KEY --repo <owner>/nixie --env release < <private_key_file>
   ```

Set both before the first push. With the variable and no secret, the `release` job of every
`main.yml` push run fails at the token step, and no release pull request opens. With no variable,
the job skips the token step and runs release-please with the workflow's own token.

## Cut a release

1. Wait for the `release` job to merge the release pull request, titled
   `chore(main): release <version>`, once its checks pass. When the pull request stays open, read
   the end of the job's "Auto-merge release PRs" step. For a failed check or a conflict, fix what
   the step names, and the next push to `main` tries the merge again. For checks that outlasted the
   wait, the step turned on GitHub's auto-merge or left the merge to the next push. To release
   sooner, merge the pull request yourself once every check on it has passed.
2. Watch the newest Main run on `main` once the merge lands. The merge may get no run of its own,
   because a third push replaces a run that waits its turn. The first passed run that holds the
   merge commit tags the release:

   ```bash
   gh run watch "$(gh run list --repo <owner>/nixie --workflow main.yml --branch main --json databaseId --jq '.[0].databaseId')" --repo <owner>/nixie
   ```

   Expect every job to pass, ending with `publish`. Expect the GitHub release to list the
   migrations, the config schema result and the image digests, and to hold the assets
   `release.json`, `config.schema.json`, `definitions-manifest.schema.json`,
   `model-gateway-linux-x64` and `SHA256SUMS`. When `release-assets` warns that the tag does not
   point at the run's commit, a later push's run tagged the release, and the release ships without
   the gateway binary and `SHA256SUMS`. No workflow attaches them to that release later. When
   `release-assets` fails, re-run the failed jobs of the same run: it uploads only the files the
   release lacks, then `release-images` and `publish` run. When it fails because the release already
   holds a different `model-gateway-linux-x64` or `SHA256SUMS`, open that asset on the release. When
   it is empty, a failed upload left it as a placeholder: delete it, then re-run the failed jobs.
   When it holds content, leave it in place, because a host may pin it, and find which run uploaded
   it. The first release, and any release that adds a sandbox image, stops at `release-images`
   instead, as [Make a new sandbox image public](#make-a-new-sandbox-image-public) says.

## Clear a failed config schema check

When the config schema check fails on a breaking change, add `!` before the colon in the pull
request's title. The `config-schema` job of `breaking-change.yml` runs again on the edit and reads
the new title, so the check turns green with no new commit.

## Make a new sandbox image public

GHCR creates each package private on its first push, and impd pulls the sandbox images without
credentials. The first release, and any release that adds a sandbox image, therefore stops at the
`release-images` job with `does not pull with no credentials`. No image carries the version yet, so
nothing can pin the release in this state.

1. Open the package settings of each image that the job names, such as
   `https://github.com/users/<owner>/packages/container/nixie-fetch/settings`.
2. Under "Danger Zone", choose "Change visibility", then "Public", and confirm with the package
   name.
3. Re-run the failed jobs of the same run, which keeps the digests the `images` job pushed:

   ```bash
   gh run rerun <run_id> --repo <owner>/nixie --failed
   ```

The nixie and web packages stay private unless you set them public the same way. A host pulls a
private package only with a GHCR credential that can read it.

## Set up a new npm package

The release publishes each npm package through trusted publishing, and npm adds a trusted publisher
only to a package that exists on the registry. Until then, the `publish` job fails for a package
that npm lacks, because no trusted publisher can authorise it. Do this once for each package the
release publishes, such as `@heynixie/contract`.

1. Create the package with a first publish under your own npm login, from an empty folder outside
   the repo. A placeholder `package.json` that holds only the name and version `0.0.0` is enough, so
   nothing needs a build:

   ```bash
   echo '{ "name": "<package_name>", "version": "0.0.0" }' > package.json
   npm publish --access public
   ```

   Expect `+ <package_name>@0.0.0`.

2. On npmjs.com, open the package's settings, and under "Trusted Publisher" choose GitHub Actions,
   with organization or user `<owner>`, repository `nixie` and workflow filename `main.yml` and
   environment name `release`.
3. Publish within 2 days, because npm needs a new trusted publisher to make its first successful
   publish in that window. With no failed run, the next release publishes the package, as
   [Cut a release](#cut-a-release) says. When a Main run since the package joined the release
   already failed on it, the next push to `main` publishes it. To publish sooner, re-run the failed
   jobs of that push run, because pack and publish run only on a push:
   `gh run rerun <run_id> --repo <owner>/nixie --failed`.

   Expect the `publish` log to end with `+ <package_name>@<version>`, and
   `npm view <package_name> version` to print that version.

## Check an attestation

Each image digest the release pushes has a build provenance attestation. Check one with the digest
from the release notes:

```bash
gh attestation verify oci://ghcr.io/<owner>/nixie@<digest> --repo <owner>/nixie \
  --signer-workflow <owner>/nixie/.github/workflows/main.yml
```

Expect `Verification succeeded!` and the release commit in the output. A private package needs
`gh auth` with a token that can read packages.

## Deploy in milestones

A deployment takes releases in milestones and skips the releases between them, so it meets a feature
only once the whole feature is built. A rollback goes back to the last release that the deployment
ran, which can be several releases back. A release built after the unknown-key rule warns on a
config key it does not know and starts, so a rollback to one needs no edit to the config. A release
built before that rule refuses to start on such a key, so remove the keys that release does not know
before a rollback to it.

## Repair a failed release

- **A job failed.** Re-run the failed jobs of the run, as in the visibility steps. The run resumes
  from the job that failed, and a partly tagged release finishes with the same digests. The next
  push to `main` also retries a failed `publish`, because each passed push run packs the packages
  and the shared workflow publishes each version that npm lacks.
- **The run is gone, or the tag stage tagged some images and its run can no longer re-run.** Finish
  the tags from the digests in the release notes, in the order `.github/scripts/tag-images.sh` tags
  them, from a checkout of the repo. When the notes are lost, take each image's digest from its
  `sha-<commit>` tag, for the commit the release tagged. The `gh` token needs the `write:packages`
  scope:

  ```bash
  gh auth token | docker login ghcr.io -u <owner> --password-stdin
  .github/scripts/tag-images.sh <version> <conversation_ref> <fetch_ref> <code_ref> <backup_ref> <web_ref> <nixie_ref>
  ```

  Each ref is a `ghcr.io/<owner>/<image>@sha256:<digest>` line. Expect one `tagged` line per image.
  A tag already on its digest stays as it is.
