# Run nixie with Compose

Run nixie with Docker Compose. The nixie release image is built for `linux/amd64`. You need Docker
Engine 28 or later with the Compose plugin 2.30 or later, and a local disk, because nixie refuses a
store on a network filesystem. nixie runs its assistant only once you connect a sandbox host. To run
nixie on a cluster, follow [Run nixie on Kubernetes](kubernetes.md).

After you copy the recipe, run every command from its folder, which holds `compose.yaml`.

## Install

1. Copy the recipe from the repository, at the release that you want, into a folder of your own:

   ```bash
   git clone --depth 1 --branch v<version> https://github.com/zgeoff/nixie.git nixie-source
   cp -R nixie-source/deploy/compose nixie
   cd nixie
   chmod 700 secrets
   ```

   `secrets/` will hold secrets, so the last command keeps other users out.

2. In `compose.yaml`, set the `image` of `setup` and `nixie` to the release's `nixie` image, by
   version and digest. The release notes list both.
3. Make the root key that nixie needs to open the store.

   ```bash
   (umask 077 && openssl rand 32 > secrets/nixie-root-key)
   ```

   Copy it somewhere safe, apart from this host and from your backups. Without it, nobody can open
   the store or a backup.

4. In `config.yaml`, set `origin` to the address your browser opens. Keep the default to open nixie
   on this host alone. To open it from another machine,
   [put a proxy that ends HTTPS in front](#put-a-proxy-in-front).
5. To let the assistant run, set `impd_url` and `impd_token_path` in `config.yaml`, and put the
   token of your [sandbox host](sandbox-host.md) in `secrets/impd-token`.
6. Make the store, start nixie, and print the code that signs your browser in:

   ```bash
   docker compose run --rm nixie install
   docker compose up --detach --wait
   docker compose exec nixie nixie enrol-code
   ```

   Expect: `installed /data/nixie.db`, then a code. Open the origin in your browser, and type it.

7. [Connect a model](models.md), because the assistant answers only once it has one. Then see what
   the [other features](connect-services.md) need.
8. [Set up your backups](#back-up), because nixie makes none on its own.

## Change a setting or a secret

1. Edit `config.yaml`, or the file in `secrets/`. Your editor lists every setting when it reads the
   schema at the address on the file's first line.
2. Start again with the change:

   ```bash
   docker compose up --detach --force-recreate --wait
   ```

   Expect: nixie healthy. A plain `up` misses a change inside a file. When nixie doesn't start, find
   the setting to fix in `docker compose logs nixie`. The same log has a `config.unknown_key`
   warning for each name that nixie doesn't know, such as a misspelt one.

To change the port or the address on this host, edit `.env`, and change `origin` with it.

## Put a proxy in front

nixie speaks plain HTTP, and needs an HTTPS origin for any address but `localhost`. Point your proxy
at `NIXIE_BIND` and `NIXIE_PORT` from `.env`.

- Turn off response buffering. Each page reads live changes from a streaming `fetch` response.
- Enable HTTP/2 or HTTP/3 to the browser so tabs can share a connection. On HTTP/1.1 each open
  stream takes a connection, so hidden tabs close their streams.
- Allow WebSocket upgrades for features such as calls and the live desktop.

nixie reads its address from `origin` alone, and trusts no forwarded header.

## Back up

Run this script from the host's scheduler, as
[Back up on a schedule](../runbooks/backup-and-restore.md#back-up-on-a-schedule) says. It has nixie
write a backup into the data volume, sends it encrypted to your storage with restic, then deletes
the local copy. Leave room in the volume for a second copy of the store and its files.

1. Save the variables that restic needs, such as `RESTIC_REPOSITORY` and `RESTIC_PASSWORD`, in
   `restic.env` beside `compose.yaml`. Put no quotes around a value, because Docker takes every
   character after the `=` as part of it. Keep other users out with `chmod 600 restic.env`, and keep
   the password beside your copy of the root key.
2. Save the script as `back-up.sh` in the same folder:

   ```bash
   #!/usr/bin/env bash
   set -euo pipefail
   cd "$(dirname "$0")"

   parent=backup
   name="$(date -u +%Y%m%dT%H%M%SZ)"
   restic() {
     docker run --rm --env-file restic.env \
       --mount "type=volume,source=nixie_data,target=/backup,volume-subpath=$parent,readonly" \
       restic/restic:<restic_version> "$@"
   }

   report="$(docker compose exec -T nixie nixie backup --to "/data/$parent/$name")" ||
     { echo "$report"; exit 1; }
   echo "$report"
   restic backup --host nixie "/backup/$name"
   docker compose exec -T nixie rm -rf "/data/$parent/$name"

   # An older backup can hold the only copy of a missing attachment.
   if [[ "$report" == *'this backup is not whole'* ]]; then
     echo 'attachments are missing, so every older backup stays' >&2
     exit 1
   fi

   restic forget --host nixie --group-by host --prune \
     --keep-hourly 24 --keep-daily 7 --keep-weekly 4 --keep-monthly 6
   ```

3. Make the repository once, then run the script:

   ```bash
   docker run --rm --env-file restic.env restic/restic:<restic_version> init
   bash back-up.sh
   ```

   Expect: `backed up /data/nixie.db into /data/backup/<name>`, then a saved snapshot. When restic
   can't send a backup, the script stops and leaves the folder in `/data/backup`. Send or delete it
   yourself, because nixie never does. When
   [attachments are missing](../runbooks/backup-and-restore.md#when-attachments-are-missing), the
   script sends the backup, then exits with code 1 before it deletes old ones.

When the repository is a folder of this host, mount it in both `docker run` commands too.

## Upgrade

1. Read the release notes for a setting that came or went. If your `compose.yaml` has a `backup`
   service, first [replace the backup job](#replace-the-backup-job-of-an-older-release). If nixie
   read a key file for a supported model provider,
   [move its setup to Models](models.md#move-model-setup-to-models). If the release removes the
   **Tasks** page, [prepare for the move to threads](upgrade-to-threads.md) before changing images.
2. [Back up before the upgrade](../runbooks/backup-and-restore.md#back-up-before-an-upgrade) by
   running the script from [Back up](#back-up), and write down the snapshot ID that restic prints.
3. In `compose.yaml`, set each `image` to the new release's, by version and digest. When the
   repository's `deploy/compose/compose.yaml` changed between the two releases, make the same change
   in yours.
4. Start the new release:

   ```bash
   docker compose up --detach --wait
   ```

   Expect: nixie healthy, with your browser still signed in. An upgrade that changes the store needs
   [room for the upgrade](../runbooks/backup-and-restore.md#make-room-for-an-upgrade).

### Replace the backup job of an older release

Do these steps while the old release still runs, before you change its images:

1. Set up the script and the schedule from [Back up](#back-up), with a new repository. The old
   release refuses a backup inside `/data/backup`, so make another folder, and set `parent=outgoing`
   in the script:

   ```bash
   docker compose exec nixie mkdir -p -m 0700 /data/outgoing
   ```

2. Wait for a scheduled backup to reach your storage, then
   [test a restore](../runbooks/backup-and-restore.md#test-a-restore) from it.
3. Remove the old job's container, which otherwise keeps running after the upgrade. An old job that
   runs later can delete keys that your older backups need.

   ```bash
   docker compose rm --stop --force backup
   ```

4. Keep `backup.env` and everything else in
   [the runbook's list for older backups](../runbooks/backup-and-restore.md#upgrade-from-a-release-with-the-backup-job).
5. In `compose.yaml`, delete the `backup` service, and `NIXIE_BACKUP_DIR` from the `nixie` service.
   Then go on with [Upgrade](#upgrade).

### Roll back an upgrade

Follow [Go back after an upgrade](../runbooks/backup-and-restore.md#go-back-after-an-upgrade).
Restore the old images in `compose.yaml`, the previous deployment settings and any mounts the
providers need. Leave out the `backup` service of an older recipe, because that job can delete keys
that your older backups need. When you need the backup, follow [Restore a backup](#restore-a-backup)
with the old images and the snapshot you wrote down.

## Restore a backup

A restore replaces the store, and loses what nixie wrote since the backup. On a new host, do steps 1
to 5 of [Install](#install) first, with the root key you kept, and put back `restic.env`.

In each command, write the name of a new volume for `<restore_volume>`.

1. Pause your backup schedule here, and on the host you lost if it still runs, so your retention
   can't delete the backup you want. Stop nixie on both. Then let `setup` make the folders and copy
   your secrets, as a new host needs:

   ```bash
   docker compose stop
   docker compose run --rm setup
   ```

2. Get the newest backup back from storage. For an older one, write its snapshot ID in place of
   `latest`.

   If the repository is a folder on the host, use the same bind mount as for [Back up](#back-up).
   Add the mount before the image name in the `docker run` command.

   ```bash
   docker volume create <restore_volume>
   docker run --rm --env-file restic.env --volume <restore_volume>:/restore restic/restic:<restic_version> restore latest --target /restore
   docker compose run --rm --no-deps --entrypoint ls --volume <restore_volume>:/restore nixie /restore/backup
   ```

   Expect: the name of the backup's folder, `<name>` below.

3. Read what the restore would do. This command changes nothing:

   ```bash
   docker compose run --rm --no-deps --volume <restore_volume>:/restore nixie restore --from /restore/backup/<name>
   ```

   Expect: a `warning:` line with what the restore loses or brings back, then a line about the files
   it adds when the backup holds `files`, then `refused unconfirmed:`. Items you forgot after the
   backup can come back even on the same host. You choose
   [which older copies to delete](../runbooks/backup-and-restore.md#after-a-forget).

4. When you accept every warning, restore it, and start nixie:

   ```bash
   docker compose run --rm --no-deps --volume <restore_volume>:/restore nixie restore --from /restore/backup/<name> --yes &&
     docker compose up --detach --wait
   ```

   Expect: `restored /data/nixie.db from /restore/backup/<name>`.

5. Sign in again with a new code from `docker compose exec nixie nixie enrol-code`. nixie starts
   held. Check that this is the backup you want. You can
   [go forward to a later one](../runbooks/backup-and-restore.md#go-forward-to-a-later-backup) while
   you still have it. Then press **Resume nixie** in the banner, or run
   `docker compose exec nixie nixie resume`.
6. Once nixie runs on the restored store, remove the volume, because it holds the keys beside the
   data:

   ```bash
   docker volume rm <restore_volume>
   ```

   Then start your backup schedule again.
