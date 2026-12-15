# Upgrade and roll back

Update the pins in your deployment repo to change releases. On upgrade, deploy the server before the
web client. On rollback, deploy the web client before the server. Before rolling back, check the
older release's compatibility with the database, configuration and shared formats. See
[release compatibility](../architecture/platform/releases.md#database-upgrades-and-rollback).

nixie reads definitions and config only as the running release defines them. Change the definitions
repo when the new release runs, because the release before it may refuse what the new one needs. A
step below says when to change something earlier.

## Upgrade

1. Read the release notes for the target release and any releases you skip. Check for required
   deployment changes and whether you can return to the release you run now.

   If your rules, task grants or tool overrides use the `note` effect, replace it before starting
   the new server. Only historical records can still contain that effect. Compare your grants with
   the [starter rules](../../deploy/compose/definitions/rules/starter.yaml). Name the tools in broad
   write rules, since a destination filter still matches calls with no destination. Check broad read
   and schedule rules too. Under the new defaults, you approve saved layout deletion.

   Check rules you edited in nixie too, including their exceptions. If any still name `note` after
   nixie combines your rules, you get the rule IDs and nixie refuses the new snapshot. Correct those
   rules on the old release. Stop the old server before switching definitions. Start the new server
   with the updated rules. If you roll back, restore the previous rules and server together.

   Before upgrading to widgets, record any layouts you want to rebuild. The upgrade clears region
   contents and saved layouts once. It keeps the grids, enrolled devices, settings and independent
   files and images. Upgrade the web client too, then reload each screen.

   If you use `model` as an MCP server ID, rename the server under `mcp.servers` before you upgrade.
   Starting with the release that adds `model.list`, nixie reserves `model` and refuses to start
   with that server ID. Use the new ID in tool names in your rules and tasks. After you deploy,
   [sign in to the renamed server](../guides/mcp-servers.md#sign-in-to-the-mcp-server).

   If you copied the coding starter rules, check `ask-coding-sessions` and `allow-coding-spawns` in
   your deployment's rules. Change `task.start/atc` to `coding.start` in the ask rule and
   `coding.start` to `coding.spawn` in the allow rule. The old allow rule lets nixie join a coding
   session without approval after the upgrade.

   If you use `connection` as a server ID under `mcp.servers`, rename it before upgrading. Nixie
   reserves that name for `connection.list` and refuses to start with the old ID. Update any tasks
   and rules that name the server's tools. After upgrading,
   [sign in to the server](../guides/mcp-servers.md#sign-in-to-the-mcp-server) under its new ID.

   If you upgrade to the release in which rules can allow package installs, check each allow rule
   whose `destinations` holds a pattern with `*`. From that release, `*` covers every email address,
   and `*@example.org` covers each address at that domain. With `*` in a rule, nixie can write to
   anyone, so narrow each rule that covers more addresses than you want. At each start, nixie logs
   `policy.rules_cover_addresses` with the ID of each such rule in force, including the rules you
   accepted through an approval.

   For the same release, copy `allow-package-installs` from
   [`starter.yaml`](../../deploy/compose/definitions/rules/starter.yaml) into your rules. Without
   that rule, each `device.add_package` call asks for your approval.

   If you upgrade to the release in which
   [rules decide every destination](../architecture/policy/decision-point.md#destinations), do these
   steps after you deploy:

   - Copy `allow-service-writes` and `allow-sends-within-limits` from the starter rules into your
     rules. A reply to a sender that no allow rule covers asks. To let the next reply run, mark the
     sender known or write a rule that covers them.
   - Check each allow rule that lists no `destinations`. It covers any destination. To limit it to
     the places you know, your own places and the places of a task, write
     `destinations: ['@known', '@owner', '@task']` into it.
   - Remove the `trust` field from each entry of `places.yaml`, because the seed refuses a file that
     still holds it. Write a [place rule](../architecture/policy/decision-point.md#place-rules) in a
     rules file for each trust other than known.

   If the release notes change the API's wire format, nixie and every client need the same release.
   Deploy the web client as soon as the server is ready, in the order for your platform below. Until
   the web client rolls out, the old web client's calls fail. Then reload each browser tab that was
   open before the deploy, because that tab still calls the API in the old format. Move each client
   outside this repo that is built from `@heynixie/contract` to the same release in the same deploy.

   If you upgrade to the release in which memory writes go through your rules, do these steps:

   - Copy `allow-memory-writes` from the starter rules into your rules. Without it, each memory
     write asks for your approval.
   - Read the `memory.proposals_lapsed` line that nixie logs at the first start. Each memory
     proposal that was still open lapses, and the line lists each one by its short ID and the kind
     of change, with no text. The lapse note in the conversation holds each fact's text. Ask nixie
     to write again each fact you still want.
   - Remove the keys that the release no longer reads, such as `owner.pronouns`, the memory write
     limits, and `policy.consent`. nixie logs `config.unknown_key` for each one that remains.
   - Remove `memory.checker_timeout_ms`, `skills.checker_timeout_ms` and `models.roles.checker`,
     because nixie no longer runs a model to review a skill that `skill.vendor` brings in.
   - Keep a backup from before the upgrade if you may roll back. The release adds a column to the
     memory versions, and an older release cannot open the database after it.

   If you upgrade to the release in which the rules decide the remaining gates, do these steps. Your
   deployment seeded its starter rules at its first seed, so it keeps them and keeps asking until
   you change them:

   - Copy `allow-shell`, `allow-scheduling`, `allow-wake-rules`, `allow-sign-in` and
     `allow-sign-ups` from the starter rules into your rules. Delete each `allow-shell-*` rule that
     `allow-shell` replaces. Without the copies, a shell command, a task definition, a Gmail wake
     rule, a sign-in and a sign-up on a site you know each ask.
   - Copy `ask-rotating-saved-accounts` from the starter rules. It asks before nixie changes the
     password of an account that nixie did not create, which the code refused before.
   - Add `coding.start` to the `tools` of `allow-coding-spawns`, with
     `destinations: ['@known', '@self', '@task']`, and delete `ask-coding-sessions` and
     `ask-stranger-with-memory`. Without that, a coding start and a task with no persona that reads
     memory keep asking. With it, a start on a repository host you marked as known runs at once, and
     a start on any other host, or a join of a session, asks.
   - Add `fetch` to the `effects` of your copy of `allow-sends-within-limits`. Without it, each
     browser click on a site you know asks.
   - Check the `destinations` of each task definition that holds a pattern with `*`. From this
     release, `*` in a task's destinations covers email addresses too, so a task with `*` can write
     to anyone. Narrow each task that covers more addresses than you want. At each start, nixie logs
     `policy.tasks_cover_addresses` with the ID of each such task in force.
   - Set `voice.rings_per_hour` and `models.limits.modelCallsPerTurn` to change the 3 rings an hour
     and the 100 model requests in a task turn. Without them, nixie keeps 3 rings and 100 model
     requests.
   - To see and edit the budgets of the paid tools, set `format: 5` in your repo's `nixie.yaml` and
     copy [`budgets/paid-tools.yaml`](../../deploy/compose/definitions/budgets/paid-tools.yaml) into
     it. Without that file, nixie keeps the same amounts.
   - With the starter rules, expect a skill write to apply at once and a prompt write to open its
     pull request at once. To see what a skill write changed, press View on its notice in the
     conversation. While that written skill is still in force, the view shows Undo. Press it to put
     back your definitions repo's version, or to remove a skill the repo lacks. A server that your
     config adds or widens applies at start, and an open or lapsed proposal for one closes at that
     start. A server that an earlier release held after you declined it stays held: change its
     entry, or remove it and add it again, to apply it.

   If you upgrade to the release that removes the read and act levels of places, do this step after
   you deploy. A place is known or blocked now, and your rules decide what each may do. A rule named
   `place-read`, `place-act`, `place-read-personal`, `place-act-personal` or `place-limits` stays in
   force as an ordinary rule that still covers only calls that name a place: find it on the rules
   page, and edit or delete it there. Marking a place known from an approval card needs no passkey
   check now. Upgrade the web client too, then reload each tab, because the old client sends the
   levels that the API refuses.

2. Before you deploy, keep a backup you can restore after the upgrade. If your backup job replaces
   the key snapshot when it next publishes a backup, see
   [local backup and restore](restore.md#restore-from-a-local-copy).
3. Use one pull request to update the image pins. For every server, web client and backup job image
   you use, pin the target tag and digest. With Compose, update the server image pin in `setup`,
   `nixie` and `enrol`. With Pulumi, update the component version and any explicit `backup.image`
   pin. Check that the updated pins match the target release.
4. Merge the pull request. Update your deployment checkout to the merged commit. Check that the
   checkout contains the target pins and the deployment changes from the release notes.
5. Follow the upgrade order for your platform below. If a step fails, check the failing service
   before deploying the next one.

## Roll back

1. Check the target release notes. If the older release cannot open the current database, keep or
   redeploy a compatible release. A restore replaces the live databases and discards writes made
   after the backup. If you still need the older release, confirm that it supports starting paused
   after a restore, then follow the [restore runbook](restore.md) with a compatible pre-upgrade
   backup.
2. For a compatible rollback, revert the upgrade in a pull request in the deployment repo. Check
   that the revert restores the previous pins and the deployment settings that go with them.
3. Merge the pull request. Update your deployment checkout to the merged commit. Check that the
   checkout contains the rollback pins.
4. Follow the rollback order for your platform below. If the live web client matches the rollback
   settings, skip its rollout. If the server reports `SchemaTooNewError`, return to a release that
   can open the database or follow step 1 to restore a backup.

## Deploy on Compose

1. From the deployment checkout, export the environment variables your deployment uses. See the
   [Compose guide](../guides/compose.md). Run `docker compose pull`. The current services keep
   running while Compose pulls images for the enabled services. Check that those images are
   available locally.
2. Run `docker compose run --rm --no-deps setup`. Check that setup exits successfully.
3. Run `docker compose up -d --wait --no-deps <service>` for each service in order. On upgrade,
   deploy the backup service if enabled, then `nixie`, then `web`. On rollback, deploy `web`, then
   `nixie`, then the backup service if enabled. Wait for each service to be running or healthy
   before deploying the next one.
4. Open the web client and check that it loads your data. If backups are enabled, check that the
   backup job publishes its next backup.

## Deploy on Kubernetes with the reference manifests

1. On upgrade, update any separate backup job first. The next backup job run uses the target image.
2. Apply each changed configuration before you apply its workload. Apply the server and web
   manifests separately with `kubectl -n <namespace> apply -f <manifest>`. On upgrade, apply the
   server first. On rollback, apply the web client first. After applying each workload, run
   `kubectl -n <namespace> rollout status statefulset/nixie` for the server or
   `kubectl -n <namespace> rollout status deployment/nixie-web` for the web client. Wait for the
   rollout to succeed before you apply the next manifest.

   If the server rollback stalls after you revert its pod template, follow the
   [StatefulSet forced rollback procedure](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/#forced-rollback).

3. On rollback, update any separate backup job after the server is ready. The next backup job run
   uses the target image.
4. Open the web client and check that it loads your data. If backups are enabled, check that the
   backup job publishes its next backup.

## Deploy with Pulumi

1. If you need to roll back the web Deployment, run `pulumi stack --show-urns`. Find the URN for the
   Deployment named `nixie-web`.
2. Run `pulumi up --target '<web_urn>'` with that URN to roll back the web Deployment. Wait for the
   rollout to finish before you update the rest of the stack.
3. Run `pulumi up`. On upgrade, check that any server StatefulSet rollout finishes before Pulumi
   updates the web Deployment or backup CronJob. On rollback, check that the full update applies the
   rollback pins to the remaining resources.
4. Open the web client and check that it loads your data. If backups are enabled, check that the
   backup job publishes its next backup.
