# Upgrade and roll back

Update the pins in your deployment repo to change releases. On upgrade, deploy the server before the
web client. On rollback, deploy the web client before the server. Before rolling back, check that
the release you want can open the current database. See
[release compatibility](../architecture/platform/releases.md#database-upgrades-and-rollback).

## Upgrade

1. Read the release notes for the target release and any releases you skip. Check for required
   deployment changes and whether you can return to the release you run now.
2. Before you deploy, keep a backup you can restore after the upgrade. If your backup job replaces
   the key snapshot when it next publishes a backup, see
   [local backup and restore](restore.md#restore-from-a-local-copy).
3. In one pull request, pin the server, web client and backup job images you use to the target
   release's tags and digests. On Pulumi, update the component version and any explicit
   `backup.image` pin. Check that the pins you updated match the target release.
4. Merge the pull request. Update your deployment checkout to the merged commit. Check that the
   checkout contains the target pins and the deployment changes from the release notes.
5. Follow the upgrade order for your platform below. If a step fails, check the failing service
   before deploying the next one.

## Roll back

1. Check the release notes against the release you intend to run. If that release cannot open the
   current database, keep or redeploy a compatible release. When you restore a backup, you replace
   the live databases and lose writes made after the backup. If you still need the older release,
   follow the [restore runbook](restore.md) with a compatible backup from before the upgrade.
2. For a compatible rollback, revert the upgrade in a pull request in the deployment repo. Expect
   the previous pins and the matching deployment settings.
3. Merge the pull request. Update your deployment checkout to the merged commit. Check that the
   checkout contains the rollback pins.
4. Follow the rollback order for your platform below. If the failed upgrade left the web client on
   the rollback release, skip the web rollout. If the server reports `SchemaTooNewError`, return to
   a release that can open the database or follow step 1 to restore a backup.

## Deploy on Compose

1. From the deployment checkout, export the environment variables your deployment uses. See the
   [Compose guide](../guides/compose.md). Run `docker compose pull`. Expect the target images to be
   available locally while the current services keep running.
2. Run `docker compose run --rm --no-deps setup`. Expect setup to exit successfully.
3. Run `docker compose up -d --wait --no-deps <service>` for each service. On upgrade, deploy the
   backup service if enabled, then `nixie`, then `web`. On rollback, deploy `web`, then `nixie`,
   then the backup service if enabled. Wait for each service to be running or healthy before
   deploying the next one.
4. Open the web client and check that it loads your data. If backups are enabled, check that the
   backup job publishes its next backup.

## Deploy on Kubernetes with the reference manifests

1. On upgrade, update any separate backup job first. Expect its next job to use the target image.
2. Apply the server and web manifests separately with `kubectl -n <namespace> apply -f <manifest>`.
   On upgrade, apply the server first. On rollback, apply the web client first. After each apply,
   run `kubectl -n <namespace> rollout status statefulset/nixie` for the server or
   `kubectl -n <namespace> rollout status deployment/nixie-web` for the web client. Expect the
   rollout to succeed before applying the next manifest.

   If the server rollback stalls after you revert its pod template, follow the
   [StatefulSet forced rollback procedure](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/#forced-rollback).

3. On rollback, update any separate backup job after the server is ready. Expect its next job to use
   the target image.
4. Open the web client and check that it loads your data. If backups are enabled, check that the
   backup job publishes its next backup.

## Deploy with Pulumi

1. On rollback, run `pulumi stack --show-urns` for your deployment stack. Find the URN for the web
   Deployment named `nixie-web`.
2. On rollback, run `pulumi up --target '<web_urn>'` with that URN. Expect the web Deployment to
   roll out before you update the rest of the stack.
3. Run `pulumi up`. On upgrade, expect the server StatefulSet to roll out before the web Deployment
   and any backup CronJob. Pulumi can update the web Deployment and backup CronJob independently
   after that. On rollback, expect the full update to bring the remaining resources to the rollback
   pins.
4. Open the web client and check that it loads your data. If backups are enabled, check that the
   backup job publishes its next backup.
