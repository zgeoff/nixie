# Run nixie on Kubernetes

Run nixie and its backups on a cluster from your Pulumi program, with the component
`@heynixie/pulumi-k8s`. You need Node 24 or Bun, Pulumi, a namespace for nixie, a storage class on a
node's own disk, and an ingress that ends HTTPS. nixie refuses a store on a network filesystem. It
runs as one pod, because one process writes the store. To run nixie on one host without a cluster,
follow [Run nixie with Compose](compose.md).

## Install

1. Add the component at the version of the release you want:

   ```bash
   bun add @heynixie/pulumi-k8s@<version> @pulumi/pulumi @pulumi/kubernetes
   ```

2. Make the root key for the store and a separate password for each backup repository.

   ```bash
   openssl rand -base64 32 | pulumi config set --secret rootKey
   openssl rand -base64 32 | pulumi config set --secret dataPassword
   openssl rand -base64 32 | pulumi config set --secret keyPassword
   ```

   Copy all three somewhere safe, apart from the cluster and from your backups. Without them, nobody
   can open a backup.

3. Set up a [sandbox host](sandbox-host.md), and save its token. Pulumi asks for the token's text:

   ```bash
   pulumi config set --secret sandboxToken
   ```

4. Call the component. Set `impd_url` to the address of your sandbox host. Take the image, with its
   digest, from the release notes. Choose the storage as
   [Back up on a schedule](../runbooks/backup-and-restore.md#back-up-on-a-schedule) says:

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
     backup: {
       environment: {
         NIXIE_BACKUP_DATA_REPOSITORY: 's3:https://storage.example.com/nixie-data',
         NIXIE_BACKUP_DATA_PASSWORD: config.requireSecret('dataPassword'),
         NIXIE_BACKUP_KEY_REPOSITORY: 's3:https://storage.example.com/nixie-keys',
         NIXIE_BACKUP_KEY_PASSWORD: config.requireSecret('keyPassword'),
         AWS_ACCESS_KEY_ID: config.requireSecret('storageKeyID'),
         AWS_SECRET_ACCESS_KEY: config.requireSecret('storageKey'),
       },
     },
   });
   ```

   Set the keys of nixie's `config.yaml` in `settings`. Each key is described in the release's
   `config.schema.json`. When a key holds the path of a secret file, put it in `secretFiles`
   instead, with the text of the file. For the key of your own model server, name its entry in
   `home_models` by ID:
   `secretFiles: { 'home_models.attic.key_path': config.requireSecret('atticKey') }`.

5. Point your ingress at `nixie.service`, port 8080. Turn on WebSocket upgrades, and HTTP/2 to the
   browser.
6. Run `pulumi up`, then print the code that signs your browser in:

   ```bash
   kubectl --namespace nixie exec nixie-0 --container nixie -- nixie enrol-code
   ```

   Expect: a code. Open the origin in your browser, and type it.

7. [Connect a model](models.md), because the assistant answers only once it has one. Then see what
   the [other features](connect-services.md) need.

When `nixie-install` fails, read `kubectl --namespace nixie logs job/nixie-install` and fix the
cause. The component never changes that job once it exists, so delete it with `kubectl`, then run
`pulumi up --refresh`.

## Upgrade

1. Read the release notes for a setting that came or went.
2. Suspend the old backup job before upgrading the server and job together. An old job that sends a
   waiting copy can remove older keys.

   ```bash
   kubectl --namespace nixie patch cronjob nixie-backup --patch '{"spec":{"suspend":true}}'
   kubectl --namespace nixie get jobs
   ```

   Wait for active backup jobs to finish before you continue.

3. Change the version of the component and `image` with its digest. If you set `backup.image`,
   update it too. Then run `pulumi up`.

   Expect: the StatefulSet updated, and your browser still signed in. A changed setting or secret
   restarts nixie the same way.

4. Start the updated job schedule with
   `kubectl --namespace nixie patch cronjob nixie-backup --patch '{"spec":{"suspend":false}}'`.

Before any rollback, even if the upgrade failed, save the startup log as described below. Then
[stop the server and job](#restore-a-backup) and mount the claim at `/data` in a temporary pod. Copy
each complete `/data/nixie.db.schema-*` folder to private storage outside the claim. Check each copy
includes `keys.db`. Leave the originals in place for the restore. Older servers remove these keys on
startup. If you need to list the copies, use this pod as `<copy_pod>` below. Delete the temporary
pod before restoring or starting a server so it releases the claim.

If you roll back, keep `backup.image` set to the new backup image so the old job can't remove keys.
Resume the schedule once the old server starts.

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

   Take the folder on the first line, such as `/data/nixie.db.schema-104-2`, whatever its number. A
   second copy at one version gets a number of its own at the end, so `nixie.db.schema-104-2` is
   newer than `nixie.db.schema-104`. Of two copies at one version with the same date, take the
   higher number. After a restore of older data, the newest copy can have a lower version than the
   others. When there is no copy, or the first line is older than your upgrade, the upgrade changed
   nothing in the store. In that case, put the old component version and `image` back, run
   `pulumi up --refresh`, and skip the steps below.

2. Do steps 1 to 5 of [Restore a backup](#restore-a-backup), with the `image` of the new release for
   `<nixie_image>`, that folder as `<copy_folder>` after `--from`, and no `fetch` container.

   Expect: a last line that starts with `restored /data/nixie.db from <copy_folder>`.

3. In your program, put back the old component version, the old `image`, and each setting that you
   changed for the new release.
4. Delete the job, then start the old release with Pulumi. Never run `kubectl scale` here, because
   it would start the new release, which upgrades the store again:

   ```bash
   kubectl --namespace nixie delete job nixie-restore
   pulumi up --refresh
   ```

   Expect: the StatefulSet updated, and `nixie-0` ready on the old image.

   Pulumi may refuse with a field conflict, because `kubectl scale` set the replicas last. Then run
   `PULUMI_K8S_ENABLE_PATCH_FORCE=true pulumi up --refresh`, which lets Pulumi set them back to 1.

5. Start the backup job again:

   ```bash
   kubectl --namespace nixie patch cronjob nixie-backup --patch '{"spec":{"suspend":false}}'
   ```

6. When the restore's last line said `nixie starts held`, do step 7 of the restore. When it said
   `with no new hold`, nixie runs its work again, unless you had paused it.

## Restore a backup

A restore replaces the store, and loses what nixie wrote since the backup. On a new cluster,
[install](#install) first, with the root key and both passwords you kept, then restore in place of
the empty store.

The fetch uses each backup's own keys. If you
[select an older snapshot](../runbooks/backup-and-restore.md#fetch-a-backup-from-storage) from an
earlier release and its original keys are gone, the job checks the newest keys from those releases.
It can't recover words whose keys were removed.

1. Stop nixie and its backup job. When the cluster you lost still runs, stop both there too, because
   a backup job that goes on can rotate away the backup you want:

   ```bash
   kubectl --namespace nixie patch cronjob nixie-backup --patch '{"spec":{"suspend":true}}'
   kubectl --namespace nixie scale statefulset nixie --replicas=0
   kubectl --namespace nixie wait --for=delete pod/nixie-0 --timeout=90s
   kubectl --namespace nixie get jobs
   ```

   A backup job that had started still runs. Delete each one that isn't complete with
   `kubectl --namespace nixie delete job <job_name> --cascade=foreground`, which returns once its
   pod has stopped.

2. Read the volume claim and the root key Secret from the StatefulSet. Use the first line for
   `<claim_name>` and the second for `<secrets_name>`. Stop if either is empty. With the wrong
   claim, the job can overwrite another store.

   ```bash
   kubectl --namespace nixie get statefulset nixie \
     --output jsonpath='{.spec.template.spec.volumes[?(@.name=="data")].persistentVolumeClaim.claimName}{"\n"}{.spec.template.spec.volumes[?(@.name=="secrets")].secret.secretName}{"\n"}'
   ```

3. Save this job as `restore.yaml`, with the images of your release, and run
   `kubectl apply --filename restore.yaml`:

   ```yaml
   apiVersion: batch/v1
   kind: Job
   metadata:
     name: nixie-restore
     namespace: nixie
   spec:
     backoffLimit: 0
     template:
       spec:
         restartPolicy: Never
         automountServiceAccountToken: false
         enableServiceLinks: false
         securityContext:
           runAsNonRoot: true
           runAsUser: 10001
           runAsGroup: 10001
           fsGroup: 10001
         initContainers:
           - name: fetch
             image: <backup_image>
             args: ['fetch', '--to', '/restore/newest']
             securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
             envFrom:
               - secretRef: { name: nixie-backup }
             volumeMounts:
               - { name: restore, mountPath: /restore }
               - { name: tmp, mountPath: /tmp }
         containers:
           - name: restore
             image: <nixie_image>
             args: ['restore', '--from', '/restore/newest']
             securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
             env:
               - { name: NIXIE_FILES_DIR, value: /data/files }
               - { name: NIXIE_BACKUP_DIR, value: /data/backup }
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

4. Read what the restore would do. It restores nothing yet, and the job fails on purpose:

   ```bash
   kubectl --namespace nixie logs --follow job/nixie-restore --container restore
   ```

   Expect: a `warning:` line for each thing you lose or that comes back, then
   `refused unconfirmed:`. Items you forgot after the backup can come back even on the same cluster.
   [Delete older copies yourself](../runbooks/backup-and-restore.md#after-a-forget).

   To cancel, go to step 6.

5. When you accept every warning, add `'--yes'` to the end of the `restore` container's `args`, and
   run the job again:

   ```bash
   kubectl --namespace nixie delete job nixie-restore
   kubectl apply --filename restore.yaml
   kubectl --namespace nixie logs --follow job/nixie-restore --container restore
   ```

   Expect: a last line that starts with `restored /data/nixie.db from /restore/newest`.

6. When you restored the copy from before an upgrade, skip this step and go on from step 3 of
   [Go back to the copy from before an upgrade](#go-back-to-the-copy-from-before-an-upgrade).
   Otherwise, delete the job, and start nixie and its backup job:

   ```bash
   kubectl --namespace nixie delete job nixie-restore
   kubectl --namespace nixie scale statefulset nixie --replicas=1
   kubectl --namespace nixie patch cronjob nixie-backup --patch '{"spec":{"suspend":false}}'
   ```

7. Sign in again with a new code. nixie starts held. Check that this is the backup you want. You can
   [go forward to a later one](../runbooks/backup-and-restore.md#go-forward-to-a-later-backup) while
   you still have it. Then press **Resume nixie** in the banner, or run `nixie resume` in the pod as
   step 6 of [Install](#install) runs `nixie enrol-code`.

## Remove it

`pulumi destroy` leaves the volume claim `nixie-data` in place, with everything nixie knows. To run
nixie on that claim again, pass `claimName: 'nixie-data'`. To erase everything, which you can't
undo, delete the claim with `kubectl`.
