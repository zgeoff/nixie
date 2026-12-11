# Releasing

Watch the Main workflow after the release pull request merges. Retry failed publishing jobs in the
workflow run that built their artifacts. If CI cannot finish tagging the images, recover the tags
from the original build's digests. See what CI publishes in
[releases and upgrades](../architecture/platform/releases.md).

## Set up the release app

1. Create a GitHub App with read and write access to Contents and Pull requests. Disable its
   webhook. Install the app on the nixie repository. Expect to see the installation in the
   repository settings.
2. Create the `release` environment. Restrict deployments to the `main` branch. Expect `main` to
   appear as the allowed deployment branch.
3. Set the repository variable `RELEASE_APP_ID` to the app's client ID. Store its private key as the
   `RELEASE_APP_PRIVATE_KEY` secret in the `release` environment. On the next push that opens a
   release pull request, expect the token step to succeed and checks to start on the pull request.

## Cut a release

1. Wait for the release pull request to merge. If it stays open, check the Main workflow's
   `Auto-merge release PRs` step for failing checks or merge conflicts. Fix any you find there.
   Expect another merge attempt when a later push to `main` reaches the release job.
2. Watch the Main workflow triggered by the merge. If GitHub replaced that queued workflow run,
   watch the Main workflow for a later push to `main` that includes the merge. Check the image tags,
   GitHub release assets and npm versions. If a job fails or you find a missing artifact, follow
   [Repair a failed release](#repair-a-failed-release).

## Clear a failed config schema check

1. If the check reports an intended compatibility break, use a Conventional Commit title with `!`
   before the colon. Expect the check to rerun and clear the compatibility failure after the edit.

## Make a new sandbox image public

If the release job reports `does not pull with no credentials`, check the named package's
visibility. Make a private package public so the sandbox host can pull it. Once you make a GHCR
package public, you cannot make it private again. See
[GitHub's package visibility settings](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility).

1. Change the named sandbox package's visibility to Public in its package settings. Expect GitHub to
   show the package as public.
2. Rerun the failed jobs from the original workflow run as described under
   [Repair a failed release](#repair-a-failed-release). Expect the pull without credentials to
   succeed.

## Set up a new npm package

1. If the package is missing from npm, publish a public placeholder at version `0.0.0` from an empty
   working directory. Sign in to npm before running these commands.

   ```bash
   printf '%s\n' '{"name":"<package_name>","version":"0.0.0"}' > package.json
   npm publish --access public
   ```

   Expect npm to report `<package_name>@0.0.0`.

2. Authorize `npm publish` for GitHub Actions. Use the repository owner, repository `nixie`,
   workflow filename `main.yml` and environment `release`. Expect to see the new publisher in the
   [trusted publisher settings](https://docs.npmjs.com/trusted-publishers/).
3. Complete the first trusted publish within two days of setting up the publisher. If publishing
   fails, rerun the failed jobs in the Main workflow run triggered by the push of the tagged commit.
   Expect `npm view <package_name>@<version> version` to print the published version.

## Check an image attestation

1. Set `image_ref` to the image's digest reference from the release notes and `owner` to the
   repository owner. Sign in to GHCR and verify the registry's attestation against the Main
   workflow.

   ```bash
   gh attestation verify "oci://$image_ref" --repo "$owner/nixie" --bundle-from-oci \
     --signer-workflow "$owner/nixie/.github/workflows/main.yml"
   ```

   Expect `Verification succeeded!`.

## Deploy in milestones

1. If you skip releases, choose a release that contains the complete feature. Check the releases you
   skipped for upgrade requirements before updating the pinned versions.
2. To roll back, use the deployment's pins from before the upgrade. Check the
   [rollback requirements](../architecture/platform/releases.md#database-upgrades-and-rollback) and
   [configuration compatibility](../architecture/platform/releases.md#configuration-and-shared-formats)
   before following the [rollback procedure](upgrades.md#roll-back).

## Repair a failed release

1. Apply any fix that takes effect when you retry the original workflow. Set `run_id` to the ID from
   the URL of the failed Main workflow run triggered by a push. Set `owner` to the repository owner.
   If you are missing npm packages or the gateway binary, use the Main workflow run triggered by the
   push of the tagged commit because the publishing jobs need that build.

   ```bash
   gh run rerun "$run_id" --repo "$owner/nixie" --failed
   ```

   Expect GitHub to retry failed jobs and the jobs that depend on them. If the tag job runs again
   without an image rebuild, expect it to use the saved digests.

### Finish missing image tags by hand

If CI cannot finish tagging the images, use the digests from the workflow run that tagged the
release.

1. Copy the digest references from the release notes. If the notes are missing, check the original
   workflow run's image build logs. If the logs are missing too, read the digest that each
   `sha-<build_commit>` tag points to, but only after you confirm the tags still point to the
   original build. Use the commit tested by the workflow that tagged the release as
   `<build_commit>`. Pass digest references to the command, never a tag. Expect a reference of the
   form `ghcr.io/<owner>/<image>@sha256:<digest>` for each image the workflow is set to tag.
2. Sign Docker in to GHCR with a classic GitHub personal access token that has `write:packages` and
   write access to those packages. Use the token owner's login. Expect Docker to report
   `Login Succeeded`. Follow the
   [GHCR sign-in steps](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry).
3. Set `version` to the release version without the Git tag's leading `v`. Set the reference
   variables to the digests from step 1. Run the command from the repository root with Docker Buildx
   and `jq` available to publish the version tags in GHCR.

   ```bash
   bash .github/scripts/tag-images.sh "$version" \
     "$conversation_ref" "$fetch_ref" "$code_ref" "$codex_ref" "$computer_ref" "$render_ref" \
     "$loop_ref" "$backup_ref" "$web_ref" "$server_ref"
   ```

   When the release's build made no image for one of these, leave that variable out of the command.
   An empty reference stops the command before it tags any image.

   Expect one `tagged` line per image, with the server last. If an existing version tag points to a
   different digest, the command stops before tagging. Check the original build's digests before
   retrying.

If you cannot confirm the original digests, or CI cannot publish missing release assets or npm
packages, cut a new release. Check its assets and packages before you deploy it.
