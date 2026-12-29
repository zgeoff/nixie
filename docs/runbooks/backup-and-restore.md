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
- For a few wrong settings, such as `NIXIE_WAKE_AFTER` without a model, read the end of the `usage:`
  line. When that line names no cause, check that you set `NIXIE_DATA_PATH` and
  `NIXIE_ROOT_KEY_PATH`.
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

When nixie is running, it makes the copy itself, and keeps working meanwhile. A running nixie copies
the files folder that `nixie start` has in `NIXIE_FILES_DIR`, and ignores the command's own
`NIXIE_FILES_DIR`. When nixie is stopped, the command copies the store, and copies the files folder
only when you set `NIXIE_FILES_DIR`. When nixie keeps files in a folder and you leave the setting
out, the command refuses.

The backup folder holds `nixie.db` and `keys.db`, and only the user who owns the store can open it.
Keep the two files together. When the backup copies the files folder, the backup folder also holds
`files`, with each whole file from the files folder. The backup leaves out each half-written file,
whose name ends in `.partial`. The backup refuses when a kept file is missing or the wrong size. Put
the folder back, fix `NIXIE_FILES_DIR`, or recover the affected files from an older backup.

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

   nixie backup --to "$folder"
   restic backup --host nixie "$folder"
   rm -rf "$folder"
   restic forget --host nixie --group-by host --prune \
     --keep-hourly 24 --keep-daily 7 --keep-weekly 4 --keep-monthly 6
   ```

   Keep `--group-by host`, because each backup has a folder name of its own, and restic otherwise
   keeps every one. When restic can't send a backup, the script stops and leaves the folder in
   `<backups_folder>`. Send or delete it yourself.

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

The backup must hold every file its store keeps outside the database, even when those files are
already at the destination. Restore adds files the destination lacks and preserves the files there.

1. Get the backup's folder back onto this machine, such as with
   `restic restore latest --target <empty_folder>`. Put your copy of the root key at
   `NIXIE_ROOT_KEY_PATH`.
2. Stop nixie.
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

   Expect: `restored <data_path> from <backup_folder>`.

5. Start nixie. It starts held: until you resume it, no task, timer, approval or send runs, and the
   conversation keeps your messages without an answer. For the reason, read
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
   When the backup holds files, a line between them says that the restore adds the files to
   `<trial_folder>/files`. If either line names your live store or files folder, stop, and fix the
   path.

2. Run the same restore with `--yes`:

   ```bash
   env -i PATH="$PATH" BUN_OPTIONS=--no-env-file NIXIE_DATA_PATH="<trial_folder>/nixie.db" \
     "${trial_files[@]}" NIXIE_ROOT_KEY_PATH="<root_key_path>" \
     nixie restore --from "<backup_folder>" --yes
   ```

   Expect: `restored <trial_folder>/nixie.db from <backup_folder>`.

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

   Check that the `files` part reports `"isReady":true`. Repeat the command if the check has yet to
   run. If the check reports missing files or files of the wrong size, keep your older backups and
   try a complete backup.

5. Press Ctrl+C to stop the trial.

   Expect: a log line with `"event":"nixie.stopped"`.

   Then delete `<trial_folder>`, which holds a full copy of your store and its keys.

## Go forward to a later backup

You can restore any later backup you still have, even after you resume. Pause your schedule first,
so it can't delete the backup you want. Stop nixie and [restore](#restore) the later backup over the
current store. You lose any changes you made since the first restore.

## Make room for an upgrade

Before nixie upgrades the store, it copies the store beside itself. Keep free space of 2.1 times the
size of the store's data on the volume that holds the store. The copy takes up to the size of the
data. While the upgrade rebuilds the store, it can write as much again. The extra tenth of the
data's size is for SQLite's log and for what a migration adds. When SQLite's temporary folder is on
that volume too, as in the Compose recipe, keep 3.1 times the size free, because a rebuild can write
as much there once more.

nixie keeps the copy it just took and the newest earlier one, and deletes the others. When there is
too little room for an upgrade, nixie first deletes earlier copies, starting with the oldest, until
there is enough. It deletes even the newest earlier one when it must. It logs each one as
`store.upgrade_copy_removed`. When all of them together wouldn't make enough room, nixie deletes
none and refuses to start with the reason `no-room`.

Read how many bytes the upgrade needs, and how many are free, in the `nixie.start_refused` log line.
To upgrade, free space or grow the volume until it has the bytes the upgrade needs free, then start
the new release again. Until then, start the release you had: the refused start changed nothing in
the store.

## Go back after an upgrade

Before starting an older release, even after a failed upgrade, stop nixie and copy every complete
`<data_path>.schema-*` folder to private storage away from the store. Verify the copies include both
`nixie.db` and `keys.db`, because older releases can delete `keys.db` from the originals on startup.
A new copy can't be restored without its keys. Leave the originals in place for rollback.

When `nixie start` refuses a store because of the release you changed to, read how to go back in the
`wayBack` of its `nixie.start_refused` log line.

- When it says that nothing in the store was changed, start the release named in the line.
- When it says that the store was upgraded, do these steps:

  1. Run the `nixie restore` command that it prints, with the release that printed it.

     Expect:
     `restored <data_path> from <copy_folder>; the store is as it was before the upgrade, with no new hold`.

  2. Start the release you had. A rollback adds a hold unless you use the exact copy the failed
     upgrade marked and the store's history hasn't advanced or changed. An earlier hold stays in
     force.

When the new release started, and turned out bad later, you can still go back to the copy from
before the upgrade. You then lose everything nixie wrote since the upgrade. These copies include the
store and keys but omit the separate files folder. Keep that folder in place. Once nixie runs,
forget again anything you forgot after the upgrade. A forgotten file comes back without its
contents, and `nixie backup` refuses with `files-missing` until you forget that file again.

Keep a marked upgrade copy beside its store for rollback. To restore an unmarked copy, follow the
regular backup requirements. If `keys.db` is missing, use a complete backup.

1. List the copies by date, newest first:

   ```bash
   ls -lt <data_path>.schema-*[0-9]/nixie.db
   ```

   Take the folder with the newest `nixie.db` as `<copy_folder>`. When the displayed times match,
   run `test "<first_copy>/nixie.db" -nt "<second_copy>/nixie.db"` in both orders. Exit code 0 means
   the first file is newer.

   When both checks exit 1, take the higher schema number. If that also ties, take the higher copy
   number, so `nixie.db.schema-104-10` comes before `nixie.db.schema-104-2`. The folder with no
   second number is copy 1. After a restore of older data, the newest copy can have a lower schema
   number than the others.

   When there is no copy, or the newest copy is older than your upgrade, the upgrade changed nothing
   in the store. In that case, stop nixie, start the release you had, and skip the steps below.

2. Stop nixie. With the new release, restore the copy:

   ```bash
   nixie restore --from <copy_folder> --yes
   ```

   Expect: `restored <data_path> from <copy_folder>`.

3. Start the release you had, sign in again, then check the time and resume nixie, as steps 7 and 8
   of [Restore](#restore) say.

If nixie starts held, the rollback added a hold or the store was already held. Start the release you
had, sign in again when nixie asks for it, then check the time and resume nixie, as steps 7 and 8 of
[Restore](#restore) say.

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
4. Check the [upgrade copies](#go-back-after-an-upgrade) beside the store. Stop nixie before
   removing obsolete copies. Leave the copy needed for an unfinished upgrade in place until you
   finish the upgrade or roll back.
