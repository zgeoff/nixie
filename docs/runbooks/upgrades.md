# Upgrade and roll back

To upgrade or roll back by one release, merge one pull request in your deployment repo that moves
the pinned images: nixie, web, and backup when the deployment runs a backup job. Then deploy, on
Compose, on Kubernetes with the reference manifests, or on Kubernetes with the Pulumi component.
[The database](../architecture/core/database.md#migrations) covers what a release does to the
database on start.

## Before an upgrade

1. Read the release notes for each migration, and for whether the release before can read the schema
   this release leaves, as the
   [release pipeline](../architecture/platform/releases.md#database-upgrades-and-rollback)
   describes.
2. When the deployment skips releases, also follow
   [deploy in milestones](releasing.md#deploy-in-milestones).
3. When your copy of the starter rules has `ask-coding-sessions` on `task.start/atc` and
   `allow-coding-spawns` on `coding.start`, edit them to match
   [`starter.yaml`](../../deploy/compose/definitions/rules/starter.yaml): ask on `coding.start`, and
   allow on `coding.spawn`. Without the edit, your allow rule covers the model's `coding.start`
   call, so a join of a coding session needs no approval.
4. Open the rules files in your deployment repo's `definitions/rules/` folder. When a rule has a
   `cel` key and no `note`, add a `note`: one plain sentence on what the condition checks. The next
   seed refuses the whole rules file when it holds such a rule. Only a rule you write by hand in
   that folder needs this. A rule that arrives through a proposal carries its own note. See
   [rule conditions](../architecture/policy/rules.md#conditions) for what a condition reads.
5. When the release notes say the release refuses the retired rule names, rename each one in the
   same pull request that moves the pins. The previous release does not know the new names. It skips
   an allow rule that holds `tasks`, drops `tasks` from an ask or deny rule, and refuses a condition
   that reads `task`. Rename the fields `definitions` and `jobs` to `tasks`, the context `job` to
   `task`, and the condition variable `definition` to `task`. Expect: the next seed reports each
   rule as unchanged, because the release's migration already moved the stored rules to the same
   names.

## Upgrade

Make the change in a pull request in the deployment repo. Take each tag and digest from the release
notes, and move every pin together.

1. Change the pins:
   - Compose: every `ghcr.io/zgeoff/nixie` image, in the `setup`, `nixie` and `enrol` services, the
     `nixie-web` image, and the `nixie-backup` image when the deployment runs a backup job.
   - Kubernetes manifests: the image in `nixie.yaml` and the image in `web.yaml`.
   - Pulumi component: the nixie image and the web image arguments, and the `@heynixie/pulumi-k8s`
     version. The version brings the release's backup image. When `backup.image` names one, move
     `backup.image` too.
2. Merge the pull request.
3. Deploy in this order: the backup job, then nixie, then web. **Why:** the backup job reads the
   snapshot set format of its own release and of the one before. The web client then only calls an
   API of its own release or a newer one, and a failed nixie step stops the rollout before the web
   client changes. The Pulumi component sets its own order, so on Pulumi follow
   [Deploy with Pulumi](#deploy-with-pulumi) in place of this one.

### Deploy on Compose

Run these on the host, in the deployment repo's checkout.

1. Fast-forward the checkout:

   ```bash
   git pull --ff-only
   ```

2. Pull the new images while the old version keeps running:

   ```bash
   NIXIE_SECRETS_FILE=<sops_file> NIXIE_AGE_KEY_FILE=<age_key_file> docker compose pull
   ```

3. Replace the backup service first:

   ```bash
   docker compose up -d --wait --no-deps <backup_service>
   ```

4. Replace nixie:

   ```bash
   docker compose up -d --wait --no-deps nixie
   ```

5. Replace the web client:

   ```bash
   docker compose up -d --wait --no-deps web
   ```

Set `NIXIE_SECRETS_FILE` and `NIXIE_AGE_KEY_FILE` on each `docker compose` command, as the
[Compose guide](../guides/compose.md) does. Steps 3 to 5 show only the command, so add the two
assignments before it.

### Deploy on Kubernetes with the manifests

The reference manifests have no backup job, so there is no backup step here. When you run a backup
job beside them, apply its change first.

1. Apply nixie, then wait for the StatefulSet:

   ```bash
   kubectl -n <namespace> apply -f nixie.yaml
   kubectl -n <namespace> rollout status statefulset/nixie
   ```

2. Apply web, then wait for its Deployment:

   ```bash
   kubectl -n <namespace> apply -f web.yaml
   kubectl -n <namespace> rollout status deployment/nixie-web
   ```

### Deploy with Pulumi

The component rolls nixie's StatefulSet first, then the web Deployment and the backup CronJob. The
backup job moves after nixie here, which is safe: it reads the snapshot set format of its own
release and of the one before. Run the update:

```bash
pulumi up
```

## Roll back

A rollback reverts the upgrade and deploys in the reverse order. When the release before reads the
schema, the revert loses no write.

1. Revert the upgrade commit in a pull request:

   ```bash
   git revert <upgrade_commit>
   ```

2. Merge the pull request.
3. Deploy in this order: web, then nixie, then the backup job. **Why:** the web client then only
   calls an API of its own release or a newer one, and the newer backup job, which reads the
   snapshot set format of the release before, keeps running until nixie has moved back.

On Compose, follow [Deploy on Compose](#deploy-on-compose) with `web` first, then `nixie`, then the
backup service. On the Kubernetes manifests, apply `web.yaml` and wait for its rollout, then apply
`nixie.yaml` and wait for the StatefulSet. With Pulumi, the update must replace web first:

1. Find the URN of the web Deployment:

   ```bash
   pulumi stack --show-urns
   ```

   Pick the line whose type is `kubernetes:apps/v1:Deployment` and whose name is `nixie-web`.

2. Update web alone:

   ```bash
   pulumi up --target <web_urn>
   ```

3. Update the rest:

   ```bash
   pulumi up
   ```

## Past a declared break

When the release notes say the release before cannot read the schema, do not revert. The older build
refuses to start, and its error names the pre-migration copy. That copy stays for `nixie rollback`,
a later stage. When a revert is already deployed, return to the newer pin through the upgrade steps.
This runbook gives no manual steps that restore a copy.

To run a release from before the break anyway, restore the backup taken before the upgrade, as the
[restore runbook](restore.md) says. You lose every change made since that backup.

## What a start keeps

Each start that takes a pre-migration copy keeps the newest 3 copies in the data directory, named
`nixie-schema-<version>.db`, and removes the older ones. See
[the database](../architecture/core/database.md#migrations) for the rule.
