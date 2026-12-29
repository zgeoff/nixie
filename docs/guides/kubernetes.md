# Run nixie on Kubernetes

Run nixie on a cluster from your Pulumi program, with the component `@heynixie/pulumi-k8s`. You need
Node 24 or Bun, Pulumi, a namespace for nixie, a storage class on a node's own disk, and an ingress
that ends HTTPS. nixie refuses a store on a network filesystem. It runs as one pod, because one
process writes the store. To run nixie on one host without a cluster, follow
[Run nixie with Compose](compose.md).

## Install

1. Add the component at the version of the release you want:

   ```bash
   bun add @heynixie/pulumi-k8s@<version> @pulumi/pulumi @pulumi/kubernetes
   ```

2. Make the root key for the store.

   ```bash
   openssl rand -base64 32 | pulumi config set --secret rootKey
   ```

   Copy it somewhere safe, apart from the cluster and from your backups. Without it, nobody can open
   the store or a backup.

3. Set up a [sandbox host](sandbox-host.md), and save its token. Pulumi asks for the token's text:

   ```bash
   pulumi config set --secret sandboxToken
   ```

4. Call the component. Set `impd_url` to the address of your sandbox host. Take the image, with its
   digest, from the release notes:

   ```ts
   import { createNixie } from '@heynixie/pulumi-k8s';
   import { Config } from '@pulumi/pulumi';

   const config = new Config();

   const nixie = createNixie('nixie', {
     namespace: 'nixie',
     image: 'ghcr.io/zgeoff/nixie:<version>@sha256:<digest>',
     origin: 'https://nixie.example.com',
     rootKey: config.requireSecret('rootKey'),
     storageClassName: 'local-path',
     settings: { owner_zone: 'Europe/Lisbon', impd_url: 'https://sandboxes.example.com' },
     secretFiles: { impd_token_path: config.requireSecret('sandboxToken') },
   });
   ```

   Set the keys of nixie's `config.yaml` in `settings`. Each key is described in the release's
   `config.schema.json`. When a key holds the path of a secret file, put it in `secretFiles`
   instead, with the text of the file.

5. Point your ingress at `nixie.service`, port 8080. Turn on WebSocket upgrades, and HTTP/2 to the
   browser.
6. Run `pulumi up`, then print the code that signs your browser in:

   ```bash
   kubectl --namespace nixie exec nixie-0 --container nixie -- nixie enrol-code
   ```

   Expect: a code. Open the origin in your browser, and type it.

7. [Connect a model](models.md), because the assistant answers only once it has one. Then see what
   the [other features](connect-services.md) need.
8. [Set up your backups](#back-up), because the component makes none.

When `nixie-install` fails, read `kubectl --namespace nixie logs job/nixie-install` and fix the
cause. The component never changes that job once it exists, so delete it with `kubectl`, then run
`pulumi up --refresh`.

## Back up

Run this script on a schedule from a machine that has `kubectl` and restic 0.17 or later, as
[Back up on a schedule](../runbooks/backup-and-restore.md#back-up-on-a-schedule) says. It has nixie
write a backup into the data volume, sends it encrypted to your storage, then deletes the copy in
the volume. Leave room in the volume for a second copy of the store and its files. Give the script
the variables that restic needs, such as `RESTIC_REPOSITORY` and `RESTIC_PASSWORD`, and make the
repository once with `restic init`.

```bash
#!/usr/bin/env bash
set -euo pipefail

parent=/data/backup
name="$(date -u +%Y%m%dT%H%M%SZ)"
in_nixie=(kubectl --namespace nixie exec nixie-0 --container nixie --)

"${in_nixie[@]}" nixie backup --to "$parent/$name"
restic backup --host nixie --stdin-filename nixie.tar --stdin-from-command -- \
  "${in_nixie[@]}" tar -cf - -C "$parent" "$name"
"${in_nixie[@]}" rm -rf "$parent/$name"
restic forget --host nixie --group-by host --prune \
  --keep-hourly 24 --keep-daily 7 --keep-weekly 4 --keep-monthly 6
```

Expect: `backed up /data/nixie.db into /data/backup/<name>`, then a saved snapshot. When restic
can't send a backup, the script stops and leaves the folder in `/data/backup`. Send or delete it
yourself, because nixie never does.

To run the script in the cluster, give a CronJob an image with both programs, and a service account
that may `get` pods and `create` `pods/exec` in nixie's namespace. That account can run any command
in nixie's pod, so use it for nothing else.

## Upgrade

1. Read the release notes for a setting that came or went. If your program passes `backup` to the
   component, first [replace the backup job](#replace-the-backup-job-of-an-older-release). If nixie
   read a key file for a supported model provider,
   [move its setup to Models](models.md#move-model-setup-to-models).
2. Check that the volume has
   [room for the upgrade](../runbooks/backup-and-restore.md#make-room-for-an-upgrade), because
   Kubernetes stops the old release before the new one can refuse to start. nixie then stays down
   until you make room or put the old release back, as below.
3. Change the version of the component, and `image` with its digest, then run `pulumi up`.

   Expect: the StatefulSet updated, and your browser still signed in. A changed setting or secret
   restarts nixie the same way.

An upgrade that rebuilds a large store can take longer than the 30 minutes that `pulumi up` waits.
When the log holds no `nixie.start_refused` line, leave the pod to finish, then run
`pulumi up --refresh`. When the pod is killed during a rebuild, the next start keeps the copy it
took and rebuilds from the beginning, with no step from you.

### Replace the backup job of an older release

Do these steps while the old release still runs, before you change its image or the component:

1. Set up the script and the schedule from [Back up](#back-up), with a new repository. The old
   release refuses a backup inside `/data/backup`, so make another folder, and set
   `parent=/data/outgoing` in the script:

   ```bash
   kubectl --namespace nixie exec nixie-0 --container nixie -- mkdir -p -m 0700 /data/outgoing
   ```

2. Wait for a scheduled backup to reach your storage, then
   [test a restore](../runbooks/backup-and-restore.md#test-a-restore) from it.
3. Suspend the old job, and wait until no backup job is active. An old job that runs later can
   delete keys that your older backups need.

   ```bash
   kubectl --namespace nixie patch cronjob nixie-backup --patch '{"spec":{"suspend":true}}'
   kubectl --namespace nixie get jobs
   ```

4. Save everything in
   [the runbook's list for older backups](../runbooks/backup-and-restore.md#upgrade-from-a-release-with-the-backup-job)
   somewhere safe. The next step deletes the Secret `nixie-backup`, which holds both repository
   passwords and the storage credentials.
5. Remove `backup` from the component's arguments, in the same change as the new version and image.
   The new component refuses a program that still passes it. Then go on with [Upgrade](#upgrade).

### Roll back an upgrade

Before any rollback, even if the upgrade failed, save the startup log as described below. Then
[stop nixie](#restore-the-store) and mount the claim at `/data` in a temporary pod. Copy each
complete `/data/nixie.db.schema-*` folder to private storage outside the claim. Check each copy
includes `keys.db`, because older releases remove it from the originals on startup. Leave the
originals in place for the restore. If you need to list the copies, use this pod as `<copy_pod>`
below. Delete the temporary pod before restoring or starting a server so it releases the claim.

Restore the previous deployment settings with the old component version and image. Include any
mounts the providers need. If you roll back to a component that takes `backup`, leave that argument
out, because the job it makes can delete keys that your older backups need.

When the new release refuses to start, `pulumi up` waits for up to 30 minutes. Read why in
`kubectl --namespace nixie logs nixie-0 --container nixie`, and press Ctrl+C. When the log says that
nothing in the store was changed, put the old component version and `image` back, and run
`pulumi up --refresh`. Without `--refresh`, Pulumi may find nothing to change, because it doesn't
know what the stopped update did. When the log says that the store was upgraded, or the release
turns out bad later, do the steps under
[Go back to the copy from before an upgrade](#go-back-to-the-copy-from-before-an-upgrade).

### Go back to the copy from before an upgrade

nixie copies the store before it upgrades it. When you go back to that copy, you lose what nixie
wrote since the upgrade.

1. Find the copy's folder. When the log prints a `nixie restore` command, take the folder after its
   `--from`. Otherwise list the copies in the temporary pod by date, newest first:

   ```bash
   kubectl --namespace nixie exec <copy_pod> -- \
     sh -c 'ls -lt /data/nixie.db.schema-*[0-9]/nixie.db'
   ```

   Take the folder with the newest `nixie.db`. If the displayed times match, use the
   [runbook's `test … -nt …` comparison](../runbooks/backup-and-restore.md#go-back-after-an-upgrade)
   in the temporary pod. For tied modification times, take the higher schema number, then the higher
   copy number within that schema. After a restore of older data, the newest copy can have a lower
   schema number than the others.

   When there is no copy, or the newest copy is older than your upgrade, the upgrade changed nothing
   in the store. In that case, put the old component version and `image` back, run
   `pulumi up --refresh`, and skip the steps below.

2. Do steps 1 to 5 of [Restore the store](#restore-the-store), with the `image` of the new release
   for `<nixie_image>`, and copy no backup into the pod. In both restore commands, use that folder
   as `<copy_folder>` after `--from`. To cancel before confirmation, go to restore step 6 with the
   current release unchanged, and stop there.

   Expect: a last line that starts with `restored /data/nixie.db from <copy_folder>`.

3. In your program, put back the old component version, the old `image`, and each setting that you
   changed for the new release.
4. Delete the restore pod, then start the old release with Pulumi. Never run `kubectl scale` here,
   because it would start the new release, which upgrades the store again.

   ```bash
   kubectl --namespace nixie delete pod nixie-restore &&
     pulumi up --refresh
   ```

   Expect: the StatefulSet updated, and `nixie-0` ready on the old image.

   Pulumi may refuse with a field conflict, because `kubectl scale` set the replicas last. Then run
   `PULUMI_K8S_ENABLE_PATCH_FORCE=true pulumi up --refresh`, which lets Pulumi set them back to 1.

5. When the restore's last line said `nixie starts held`, do step 7 of the restore. When it said
   `with no new hold`, nixie runs its work again, unless you had paused it. Then start your backup
   schedule again.

## Restore a backup

When you restore a backup, you replace the store and lose everything nixie wrote since the backup.

### Prepare a new cluster

Skip to [Restore the store](#restore-the-store) on the original cluster.

1. Pause your backup schedule, so backups of the empty store can't push out the one you need. If the
   old cluster still runs, stop nixie there as in step 1 of [Restore the store](#restore-the-store),
   and leave it stopped.
2. Switch to the new cluster and [install](#install) through step 6. In step 2, set `rootKey` from
   your saved value in place of a random one.

### Restore the store

1. Pause your backup schedule, then stop nixie on the cluster where you want to restore the store.

   ```bash
   kubectl --namespace nixie scale statefulset nixie --replicas=0
   kubectl --namespace nixie wait --for=delete pod/nixie-0 --timeout=90s
   ```

2. Read the volume claim and the root key Secret from the StatefulSet. Use the first line for
   `<claim_name>` and the second for `<secrets_name>`. Stop if either is empty. With the wrong
   claim, the restore can overwrite another store.

   ```bash
   kubectl --namespace nixie get statefulset nixie \
     --output jsonpath='{.spec.template.spec.volumes[?(@.name=="data")].persistentVolumeClaim.claimName}{"\n"}{.spec.template.spec.volumes[?(@.name=="secrets")].secret.secretName}{"\n"}'
   ```

3. Save this pod as `restore.yaml` with the image of your release.

   ```yaml
   apiVersion: v1
   kind: Pod
   metadata:
     name: nixie-restore
     namespace: nixie
   spec:
     restartPolicy: Never
     automountServiceAccountToken: false
     enableServiceLinks: false
     securityContext:
       runAsNonRoot: true
       runAsUser: 10001
       runAsGroup: 10001
       fsGroup: 10001
     containers:
       - name: restore
         image: <nixie_image>
         command: ['sleep', 'infinity']
         securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
         env:
           - { name: NIXIE_FILES_DIR, value: /data/files }
         volumeMounts:
           - { name: data, mountPath: /data }
           - { name: root-key, mountPath: /run/secrets, readOnly: true }
           - { name: restore, mountPath: /restore }
           - { name: tmp, mountPath: /tmp }
     volumes:
       - { name: data, persistentVolumeClaim: { claimName: <claim_name> } }
       - { name: root-key, secret: { secretName: <secrets_name>, defaultMode: 0440 } }
       - { name: restore, emptyDir: {} }
       - { name: tmp, emptyDir: {} }
   ```

   ```bash
   kubectl create --filename restore.yaml
   kubectl --namespace nixie wait --for=condition=Ready pod/nixie-restore --timeout=5m
   ```

   Then copy the newest backup from your storage into the pod. For an older one, write its snapshot
   ID in place of `latest`.

   ```bash
   set -o pipefail
   restic dump latest /nixie.tar |
     kubectl --namespace nixie exec --stdin nixie-restore -c restore -- tar -xf - -C /restore
   kubectl --namespace nixie exec nixie-restore -c restore -- ls /restore
   ```

   Expect: the name of the backup's folder, `<name>` below. Stop if a command fails. If the pod
   disappears, the copy goes with it. If you replace the pod, copy the backup in and preview the
   restore again before you confirm.

   On a new cluster only, check that the claim holds just the installation you can discard. Move its
   store aside so you can put it back if you cancel.

   ```bash
   kubectl --namespace nixie exec nixie-restore -c restore -- sh -ec '
     cd /data
     test -f nixie.db
     mkdir -m 700 aside
     mv nixie.db* aside/
     test -f aside/nixie.db
   '
   ```

   If the move fails or you lose the connection, leave nixie stopped. Inspect both folders. Continue
   only when `aside` holds the entire empty store and no `nixie.db*` remains in `/data`.

4. Preview the restore in the same pod.

   ```bash
   kubectl --namespace nixie exec nixie-restore -c restore -- nixie restore --from /restore/<name>
   ```

   Expect warnings followed by `refused unconfirmed:` and exit code 2. Stop on any other error.
   Items you forgot after the backup can come back even on the same cluster. You choose
   [which older copies to delete](../runbooks/backup-and-restore.md#after-a-forget).

   To cancel a rollback or a backup restore on the original cluster before confirmation, go to
   step 6. Leave the current component version, image and settings unchanged.

   To cancel before confirmation on a new cluster, put the empty store back first. If the pod is
   gone, recreate it and wait for it to become ready.

   ```bash
   kubectl --namespace nixie exec nixie-restore -c restore -- sh -ec '
     cd /data
     test -f aside/nixie.db
     for path in nixie.db*; do
       test ! -e "$path" && test ! -L "$path" || exit 1
     done
     mv -n aside/nixie.db* .
     rmdir aside
     test -f nixie.db
     echo "Store back in place"
   '
   ```

   Wait for `Store back in place` and a successful exit. On failure, leave nixie stopped and inspect
   both folders. On success, skip step 5.

5. Confirm in the same pod only if you accept every warning.

   ```bash
   kubectl --namespace nixie exec nixie-restore -c restore -- nixie restore --from /restore/<name> --yes
   ```

   Expect a successful exit and a last line starting with
   `restored /data/nixie.db from /restore/<name>`. Otherwise leave nixie stopped and inspect the
   store. Don't use the cancellation commands after confirmation.

6. Only if you confirmed the restore of a copy from before an upgrade, return to step 3 of
   [Go back to the copy from before an upgrade](#go-back-to-the-copy-from-before-an-upgrade).
   Otherwise delete the pod, then start nixie only after deletion succeeds.

   ```bash
   kubectl --namespace nixie delete pod nixie-restore &&
     kubectl --namespace nixie scale statefulset nixie --replicas=1
   ```

   Stop if deletion or scaling fails.

   If you cancelled, wait for `nixie-0` to become ready on the current image. On the original
   cluster, start your backup schedule again. On a new cluster, keep it paused, so the empty store
   can't push out your backup. In either case, stop here.

7. Sign in again with a new code. nixie starts held. Check that this is the backup you want. You can
   [go forward to a later one](../runbooks/backup-and-restore.md#go-forward-to-a-later-backup) while
   you still have it. Then press **Resume nixie** in the banner, or run `nixie resume` in the pod as
   step 6 of [Install](#install) runs `nixie enrol-code`.

8. Once you've checked the restore and resumed nixie, start your backup schedule again.

## Remove it

`pulumi destroy` leaves the volume claim `nixie-data` in place, with everything nixie knows. To run
nixie on that claim again, pass `claimName: 'nixie-data'`. To erase everything, which you can't
undo, delete the claim with `kubectl`.
