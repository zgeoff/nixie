# Back up and restore a store

Back nixie up [by hand](#back-up) before you move it to another disk, and
[on a schedule](#back-up-on-a-schedule) with your own scheduler. Restoring an older backup can bring
back items you forgot, even over the same installation. If you don't want them back,
[delete the older copies yourself](#after-a-forget).

Run each `nixie` command with the same `NIXIE_DATA_PATH`, `NIXIE_ROOT_KEY_PATH` and
`NIXIE_FILES_DIR` as `nixie start`, except when you [test a restore](#test-a-restore).

If you come from a release that sent backups to storage itself, first
[move its backups to your own schedule](#upgrade-from-a-release-with-the-backup-job).

When `nixie start` refuses, look for the cause in its output:

- For most wrong settings, read the `refused <reason>:` line.
- For a few wrong settings, such as a `NIXIE_COMPACTION_HEADS_UP` that is not below
  `NIXIE_COMPACTION_THRESHOLD`, read the end of the `usage:` line. When that line names no cause,
  check that you set `NIXIE_DATA_PATH` and `NIXIE_ROOT_KEY_PATH`.
- For any other refusal, read the `reason` and `detail` of the `nixie.start_refused` log line.

## Back up

1. Run the backup, and name a folder that doesn't exist yet. Keep it out of `NIXIE_FILES_DIR`, where
   nixie keeps your files. The backup refuses that folder with `folder-reserved`.

   ```bash
   nixie backup --to <backup_folder>
   ```

   Expect: `backed up <data_path> into <backup_folder>`, with the time to copy the store and any
   separate files, and exit code 0.

2. Keep a copy of the root key file at `NIXIE_ROOT_KEY_PATH` somewhere safe, apart from the backup.
   The backup holds no root key, and opens only with that key.
3. Encrypt the folder before you put it in storage. nixie seals the contents of each record, but
   someone without the root key can still read other parts of the database.

When nixie is running, it makes the copy and keeps working. It reads attachments from the
`NIXIE_FILES_DIR` that `nixie start` uses. When nixie is stopped, set the command's
`NIXIE_FILES_DIR` to the folder that holds its attachments. If the store keeps attachments in a
folder and you leave the setting out, the command refuses.

The backup folder holds `nixie.db` and `keys.db`, and only the user who owns the store can open it.
Keep the two files together. For attachments stored outside SQLite, the backup has a `files` folder
with each one that nixie could find.

### When attachments are missing

Look for a `warning: this backup is not whole` line in the output of each backup. When some
attachments are missing from the `NIXIE_FILES_DIR` folder, or have the wrong size, nixie backs up
everything else and exits with code 0. It lists each of those attachments in a line of its own, such
as `missing <file_id>, image/png, uploaded 2026-03-04`. It can't give the file's name, because the
name is encrypted.

Copy each listed file into the `NIXIE_FILES_DIR` folder from the `files` folder of an older backup,
where it has the same `<file_id>` as its name. If you have no copy left, ask nixie to forget the
file by its ID. Every backup lists the file until you do one of these. Until then, keep every older
backup, and stop any schedule of your own that deletes them.

The backup refuses with `files-missing` when the folder holds none of the attachments, because the
disk may not be mounted. Mount the folder or fix `NIXIE_FILES_DIR`. If you lost every attachment,
copy at least one back, or forget them all, before you back up again.

## Back up on a schedule

Schedule `nixie backup` with your own tools, such as cron and [restic](https://restic.net). nixie
sends no backup anywhere, deletes none, and doesn't tell you when one is late. The example below
backs up a nixie on this machine. For the commands in containers, see
[Compose](../guides/compose.md#back-up) or [Kubernetes](../guides/kubernetes.md#back-up).

1. Make one restic repository for each nixie with `restic init`. Keep its password and your copy of
   the root key somewhere safe, apart from the backups. Without both, no backup opens.
2. Save this script as `back-up-nixie.sh`. Give it the settings of `nixie start` and the variables
   that restic needs for your storage:

   ```bash
   #!/usr/bin/env bash
   set -euo pipefail

   folder="<backups_folder>/$(date -u +%Y%m%dT%H%M%SZ)"

   report="$(nixie backup --to "$folder")" || { echo "$report"; exit 1; }
   echo "$report"
   restic backup --host nixie "$folder"
   rm -rf "$folder"

   # An older backup can hold the only copy of a missing attachment.
   if [[ "$report" == *'this backup is not whole'* ]]; then
     echo 'attachments are missing, so every older backup stays' >&2
     exit 1
   fi

   restic forget --host nixie --group-by host --prune \
     --keep-hourly 24 --keep-daily 7 --keep-weekly 4 --keep-monthly 6
   ```

   Keep `--group-by host`, because each backup has a folder name of its own, and restic otherwise
   keeps every one. When restic can't send a backup, the script stops and leaves the folder in
   `<backups_folder>`. Send or delete it yourself. When nixie or this machine stops during a backup,
   a folder whose name ends in `.partial` can stay there with a copy of your keys. Delete it once no
   backup is running.

   When [attachments are missing](#when-attachments-are-missing), the script still sends the backup.
   Then it exits with code 1 before it deletes old backups, because one of them can hold the only
   copy.

3. Run the script from your scheduler, as the user that nixie runs as:

   ```text
   0 * * * * <scripts_folder>/back-up-nixie.sh
   ```

   Expect: exit code 0, and the new backup in `restic snapshots`. Have your scheduler tell you when
   the script fails or stops running.

4. [Test a restore](#test-a-restore) from storage now, and again every few months.

## Restore

A restore replaces the store with the backup's data and keys. You lose what nixie wrote since the
backup, and items you forgot can come back. A complete backup needs no keys from the live store. If
the restore refuses because `nixie.db` and `keys.db` don't belong together, or because `keys.db` has
lost keys, choose another backup.

When the store in place is too damaged to open, the restore moves it to `<data_path>.damaged-<time>`
and prints where it went. It can hold your keys, so once you no longer need it, delete it and any
`-wal` and `-shm` file of the same name.

Restore adds files the destination lacks and preserves the files there. When neither the backup nor
the destination has a complete copy of an attachment, the restore brings back everything else and
lists that attachment. If a file at the destination differs from a complete copy in the backup, the
restore refuses. Keep both copies. Restore the backup in a [trial](#test-a-restore) and
[open the attachment there](#open-an-attachment-in-the-trial). If the backup file opens, move the
destination copy aside and retry.

1. Get the backup's folder back onto this machine, such as with
   `restic restore latest --target <empty_folder>`. Put your copy of the root key at
   `NIXIE_ROOT_KEY_PATH`.
2. Stop nixie, and close any other program that has the store open, such as a database browser.
3. Run the restore without `--yes`, and read the warning it prints:

   ```bash
   nixie restore --from <backup_folder>
   ```

   Expect: a `warning:` line with what the restore loses or brings back, then a line about the files
   it adds when the backup holds `files`, then `refused unconfirmed:` and the command with `--yes`.
   Nothing changes.

4. Run it again with `--yes`:

   ```bash
   nixie restore --from <backup_folder> --yes
   ```

   Expect: `restored <data_path> from <backup_folder>`. If a `warning: the restored store lacks`
   line and `missing` lines follow, copy those files into the `NIXIE_FILES_DIR` folder from the
   `files` folder of another backup.

5. Start nixie. Nixie holds thread work, timers, approvals and sends until you resume it. You can
   still post messages while held. For the reason, read
   [decision 0079](../decisions/0079-a-restored-store-starts-held.md).
6. Sign each device in again with a code from `nixie enrol-code`. The first start signed every
   device out, so a device that you signed out after the backup can't get back in.
7. Check that the store is from the time you want. You can
   [go forward to a later backup](#go-forward-to-a-later-backup) while you still have it.
8. To run the held work again, press **Resume nixie** in the banner the web client shows on every
   page, or run `nixie resume` on the host. To read what the restore cut first, run
   `nixie recovery`.
9. Delete `<backup_folder>` once you no longer need it on this machine. It holds the keys beside the
   data.

## Test a restore

Restore a backup into a folder of its own. Your live nixie can keep running.

1. Restore into a new trial folder without `--yes`. Use the backup's root key as `<root_key_path>`.
   Keep steps 1–3 in the same Bash shell. The commands set `NIXIE_FILES_DIR` when the backup has a
   `files` folder. Leave it unset when the backup keeps attachments in SQLite. Use `env -i` on each
   command to clear the live environment and `BUN_OPTIONS=--no-env-file` to stop Bun from loading
   `.env` files.

   ```bash
   trial_files=()
   if [ -d "<backup_folder>/files" ]; then
     trial_files=("NIXIE_FILES_DIR=<trial_folder>/files")
   fi
   mkdir "<trial_folder>" &&
     env -i PATH="$PATH" BUN_OPTIONS=--no-env-file NIXIE_DATA_PATH="<trial_folder>/nixie.db" \
       "${trial_files[@]}" NIXIE_ROOT_KEY_PATH="<root_key_path>" \
       nixie restore --from "<backup_folder>"
   ```

   Expect: `warning: there is no store at <trial_folder>/nixie.db`, then `refused unconfirmed:`.
   When the backup holds files, check that the destination for those files is
   `<trial_folder>/files`. If you see your live store or files folder in the preview, fix the path
   before continuing.

2. Run the same restore with `--yes`:

   ```bash
   env -i PATH="$PATH" BUN_OPTIONS=--no-env-file NIXIE_DATA_PATH="<trial_folder>/nixie.db" \
     "${trial_files[@]}" NIXIE_ROOT_KEY_PATH="<root_key_path>" \
     nixie restore --from "<backup_folder>" --yes
   ```

   Expect: `restored <trial_folder>/nixie.db from <backup_folder>`. If it refuses with
   `no-files-dir`, the backup lost its `files` folder. Run
   `trial_files=("NIXIE_FILES_DIR=<trial_folder>/files")`, then repeat this step to restore without
   the attachments.

3. Start nixie on the restored store. The trial runs without a model or a listening port.

   ```bash
   env -i PATH="$PATH" BUN_OPTIONS=--no-env-file NIXIE_DATA_PATH="<trial_folder>/nixie.db" \
     "${trial_files[@]}" NIXIE_ROOT_KEY_PATH="<root_key_path>" \
     nixie start
   ```

   Expect: a log line with `"event":"nixie.running"` and `"dataPath":"<trial_folder>/nixie.db"`. You
   then know that the restored store opens with your root key. If restore or startup fails, keep
   your older backups. Fix the reported problem. Delete `<trial_folder>`. Start a new trial with
   another backup.

4. While the trial runs, check its health from another terminal:

   ```bash
   env -i PATH="$PATH" BUN_OPTIONS=--no-env-file NIXIE_DATA_PATH="<trial_folder>/nixie.db" nixie health
   ```

   Check that the `files` part reports `"isReady":true`. This checks file presence and size. Repeat
   the command if the check has yet to run. If the check reports missing files or files of the wrong
   size, keep your older backups and try a complete backup.

5. Press Ctrl+C to stop the trial.

   Expect: a log line with `"event":"nixie.stopped"`.

   To check an attachment, [open it in the trial](#open-an-attachment-in-the-trial) before deleting
   `<trial_folder>`. Otherwise, delete `<trial_folder>` now. It holds a full copy of your store and
   its keys.

### Open an attachment in the trial

1. After stopping the trial, start it again from the same Bash shell. Choose an unused local port.
   Set `<web_client_folder>` to the web client directory from the trial's nixie build (`/app/web`
   inside the release image).

   ```bash
   env -i PATH="$PATH" BUN_OPTIONS=--no-env-file NIXIE_DATA_PATH="<trial_folder>/nixie.db" \
     "${trial_files[@]}" NIXIE_ROOT_KEY_PATH="<root_key_path>" \
     NIXIE_PORT="<trial_port>" NIXIE_WEB_DIR="<web_client_folder>" nixie start
   ```

2. From another terminal, get a sign-in code for the trial:

   ```bash
   env -i PATH="$PATH" BUN_OPTIONS=--no-env-file NIXIE_DATA_PATH="<trial_folder>/nixie.db" \
     nixie enrol-code
   ```

3. In a separate browser profile, open `http://localhost:<trial_port>` and sign in with that code.
   Leave nixie held. Find the message or item that references the attachment. Download and open the
   file. If it does not open, keep both copies and try another backup.
4. Stop the trial with Ctrl+C. Delete `<trial_folder>` when you finish checking the backup.

## Go forward to a later backup

You can restore any later backup you still have, even after you resume. Pause your schedule first,
so it can't delete the backup you want. Stop nixie and [restore](#restore) the later backup over the
current store. You lose any changes you made since the first restore.

## Back up before an upgrade

nixie takes no copy of the store before it upgrades it. Before you start a new release:

1. [Back up](#back-up) with the release you have.
2. Move the backup off the machine, and write down where it is. Keep your schedule from deleting it
   until you know the new release works.

## Make room for an upgrade

While an upgrade rebuilds the store, it can write as much again as the store's data takes. Keep free
space of 1.1 times the size of that data on the volume that holds the store. When SQLite's temporary
folder is on that volume too, as in the Compose recipe, keep 2.1 times the size free. nixie doesn't
check the room first, so on a full volume the upgrade fails.

## Go back after an upgrade

An upgrade is more than one transaction. nixie commits the migrations first, in more than one step,
and then rebuilds what it derives from the log. When a migration fails, or is killed, nixie keeps
nothing from that migration's transaction. The old release refuses the store with the reason
`newer-store` if it finds a newer migration or projection version.

When the new release refuses to start, read the `reason` and `detail` of its `nixie.start_refused`
log line. To go back:

1. Stop nixie, and start the release you had. When it starts, you're done.
2. When it refuses with `newer-store`, stop nixie, and [restore](#restore) the backup you took
   before the upgrade, with the release you had. You lose what nixie wrote since that backup.

When the new release started, and turned out bad later, stop nixie and restore that backup with the
release you had. You lose what nixie wrote since the backup, and anything you forgot after it can
come back.

## Upgrade from a release with the backup job

A release that includes the backup job, such as 0.191.0, stages its own backups, and a separate
program, `nixie-backup`, sends them to two restic repositories. After the upgrade, nixie does
neither. Do these steps in order, so you're never without a backup. For the commands in containers,
see [Compose](../guides/compose.md#replace-the-backup-job-of-an-older-release) or
[Kubernetes](../guides/kubernetes.md#replace-the-backup-job-of-an-older-release).

1. On the release you have, [set up your own schedule](#back-up-on-a-schedule) with a new
   repository. Write the backups outside the folder in `NIXIE_BACKUP_DIR`, because the old release
   refuses that one.
2. Wait for a scheduled backup to reach your storage, then [test a restore](#test-a-restore) from
   it.
3. Stop the old job for good. An old job that runs later can delete keys that your older backups
   need.
4. Keep both old repositories, both passwords, the storage credentials, the root key, and the old
   `nixie-backup` image or program, for as long as you may want a backup from them. Only that
   program can pair the data in one repository with the keys in the other.
5. Upgrade nixie. In the same change, remove `NIXIE_BACKUP_DIR` and `NIXIE_BACKUP_EVERY`, or
   `backup_dir` and `backup_every` in the settings file. If you leave one, nixie still starts, and
   logs a `config.unknown_key` warning that scheduled backups have stopped.

To fetch a backup from the old repositories, use the old `nixie-backup`. Follow
[Fetch a backup from storage in the 0.191.0 runbook](https://github.com/zgeoff/nixie/blob/v0.191.0/docs/runbooks/backup-and-restore.md#fetch-a-backup-from-storage).
If the fetched folder holds data and keys from the same snapshot and every file the database
expects, [restore](#restore) it with the release you run now.

nixie never deletes what the old release left in the folder that `NIXIE_BACKUP_DIR` named. Check the
numbered folders against the restore requirements above before relying on them as backups.

## After a forget

When you forget an item, nixie removes its keys from the live store. A conversation or tool result
that repeated the words keeps its own copy. nixie leaves backups and exports alone. If you don't
want an older copy to bring the item back, delete that copy:

1. Make a new backup, as [Back up](#back-up) says, and [test a restore](#test-a-restore) from it.
2. Check what you still need from older copies. You can't undo deleting the last copy.
3. Delete unwanted copies from your storage, and any versions your storage provider retained.
   Include manual backups, restored folders, exports, copies on other disks and the repositories of
   the [old backup job](#upgrade-from-a-release-with-the-backup-job).
4. Delete each `.partial` folder that a stopped backup left where you write your backups, because it
   can hold your keys.
5. Delete any `<data_path>.schema-*` folder and any `<data_path>.damaged-*` file beside the store.
   Each can hold a copy of the store with its keys, and nixie neither reads nor removes it.
