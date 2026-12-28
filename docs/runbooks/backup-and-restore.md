# Back up and restore a store

Let nixie [back itself up on a schedule](#back-up-on-a-schedule), or [back up by hand](#back-up)
before you move nixie to another disk. Restoring an older backup can bring back items you forgot,
even over the same installation. [Delete older copies yourself](#after-a-forget) to remove them.

Run each `nixie` command with the same `NIXIE_DATA_PATH`, `NIXIE_ROOT_KEY_PATH`, `NIXIE_FILES_DIR`
and `NIXIE_BACKUP_DIR` as `nixie start`, except in the trial restore in
[After a forget](#after-a-forget). Give that restore a data path and a files folder of its own, and
no backup folder. When a `nixie` command can't go on, it prints `refused <reason>:` and the cause,
and most refusals then say what to do. When `nixie start` refuses, read the same in the `reason` and
`detail` of its `nixie.start_refused` log line.

## Back up

1. Run the backup, and name a folder that doesn't exist yet. Keep it out of `NIXIE_BACKUP_DIR`,
   where nixie removes old copies, and out of `NIXIE_FILES_DIR`, where nixie keeps your files. The
   backup refuses both with `folder-reserved`.

   ```bash
   nixie backup --to <backup_folder>
   ```

   Expect: `backed up <data_path> into <backup_folder>`, with how long the copy took.

2. Keep a copy of the root key file at `NIXIE_ROOT_KEY_PATH` somewhere safe, apart from the backup.
   The backup holds no root key, and opens only with that key.

When nixie is running, it makes the copy itself, and works on meanwhile. A running nixie copies the
files folder that `nixie start` has in `NIXIE_FILES_DIR`, and ignores the command's own
`NIXIE_FILES_DIR`. When nixie is stopped, the command copies the store, and copies the files folder
only when you set `NIXIE_FILES_DIR`. When nixie keeps files in a folder and you leave the setting
out, the command refuses.

The backup folder holds `nixie.db` and `keys.db`, and only the user who owns the store can open it.
When the backup copies the files folder, the backup folder also holds `files`, with each whole file
from the files folder. The backup leaves out each half-written file, whose name ends in `.partial`.
When the files folder doesn't exist yet, because nixie has kept no files, make an empty folder at
`NIXIE_FILES_DIR` before you back up.

## Back up on a schedule

By default, nixie stages a backup every hour. A separate program, `nixie-backup`, encrypts the
copies with [restic](https://restic.net) and sends them to storage. It keeps the keys for each
backup in a separate repository for as long as it keeps the data. Rotation leaves keys from earlier
releases tagged `publish-N` in place. An older backup in another repository can still need those
keys.

Stop the old job before upgrading nixie and the job together. An old job can delete older keys when
it sends a waiting copy, and it refuses copies staged by the new server. Keep old jobs away from
these repositories even if you roll back the server. The new job can still send older copies using
the live files folder. New copies include the encrypted files they need, so allow space for them in
`NIXIE_BACKUP_DIR`. Keep the same two repositories, passwords and settings.

The [Compose](../guides/compose.md) and [Kubernetes](../guides/kubernetes.md) installs run both for
you, so do only steps 2 and 4 here, and give the job its settings as those guides say.

1. Build the job in a checkout of this repository, on a machine with Bun and restic. Where this
   runbook says `nixie-backup`, run `bun <checkout>/apps/backup-job/dist/main.js`.

   ```bash
   cd apps/backup-job && bun run build
   ```

   Expect: `dist/main.js`.

2. Make two empty places in your storage, one for the data and one for the keys. Check whether your
   storage keeps deleted versions and how long they stay. They can still hold items you forgot.
3. Start nixie with `NIXIE_BACKUP_DIR` set to a folder that isn't inside `NIXIE_FILES_DIR` and
   doesn't hold it, the store or the root key. To back up more or less often, set
   `NIXIE_BACKUP_EVERY` to a duration such as `30m`. To turn these backups off, set it to `off`.

   Expect: a folder such as `000000000001` in the backup folder, with a file named `complete`.

4. Choose one password for the data repository and one for the key repository. Keep both somewhere
   safe, apart from the backups and beside your copy of the root key. Without all three, no backup
   in storage opens.
5. Run the job every few minutes from your scheduler, as the user that nixie runs as. Give it
   nixie's `NIXIE_BACKUP_DIR` and `NIXIE_FILES_DIR`, the settings below, and the variables that
   restic needs for your storage, such as `AWS_ACCESS_KEY_ID`. Never give nixie the passwords or
   those variables.

   ```bash
   nixie-backup run
   ```

   Expect: a log line with `"event":"backup.published"`, and exit code 0. The job makes both
   repositories when it sends its first backup.

   Without a scheduler, keep `nixie-backup loop` running instead.

| Setting for the job                                            | What it holds                                        |
| -------------------------------------------------------------- | ---------------------------------------------------- |
| `NIXIE_BACKUP_DATA_REPOSITORY`                                 | The restic address of the data repository            |
| `NIXIE_BACKUP_DATA_PASSWORD`                                   | Its password                                         |
| `NIXIE_BACKUP_KEY_REPOSITORY`                                  | The restic address of the key repository             |
| `NIXIE_BACKUP_KEY_PASSWORD`                                    | Its password                                         |
| `NIXIE_BACKUP_RESTIC`                                          | The path of restic, when it isn't on the `PATH`      |
| `NIXIE_BACKUP_POLL_SECONDS`                                    | Seconds the loop waits between passes: 60 by default |
| `NIXIE_BACKUP_KEEP_HOURLY`, `_DAILY`, `_WEEKLY` and `_MONTHLY` | How many backups stay, by default 24, 7, 4 and 6     |

The job rotates older backups once it verifies a new pair. When the backup lacks files, the job
keeps older backups because they may hold the only copies of those files.

To move to other storage, change both repository addresses together. The job refuses to start a new
key repository while the data repository holds backups. Keep the old passwords and root key until
you have checked the new backup and decided which old copies to delete.

Give each nixie its own two repositories, also when one started as a copy of the other. The job
can't tell two copies of one store apart, so either job could rotate away the other's backups.

When the key repository holds the keys of another nixie, or of a store you had before, the job sends
nothing to protect those backups from rotation. The failure then starts with
`the key repository holds the only keys to`. Choose one:

- **To go on from those backups,** stop nixie and move aside the files that it wrote since you
  installed it: the store at `NIXIE_DATA_PATH`, with every file beside it whose name starts with the
  store's. Then [fetch the newest backup](#fetch-a-backup-from-storage) and restore it, with the
  root key that belongs to it.
- **To start afresh and keep those backups,** give the job a new address for each repository, then
  run `nixie stage-backup` and the job. Both addresses can be new folders in the same storage. Keep
  the old passwords and the old root key for as long as you keep the old backups.
- **To start afresh and lose those backups,** which you can't undo, delete everything at both
  addresses, then run `nixie stage-backup` and the job.

To back up at once, run `nixie stage-backup`, then the job. nixie refuses with `set-waits` while an
earlier copy still waits for the job.

`nixie health` reports backups as not ready after two intervals in which storage received none, or
when the newest backup doesn't open. To check that it opens, nixie asks the job for it every 30
days.

## Fetch a backup from storage

1. On the host that you restore to, set the job's repository settings and your storage's variables.
   Read access to storage is enough. Where nixie or its job already runs, also set
   `NIXIE_BACKUP_DIR` and `NIXIE_FILES_DIR` as the job has them, so that the fetch can refuse a
   folder inside either one.
2. To go back further than the newest backup, list the backups in storage, and copy the `snapshotID`
   of the one you want from a line whose `repository` is `data`. Its `time` is when the job sent it
   to storage, in UTC.

   ```bash
   nixie-backup snapshots
   ```

   The list includes unfinished snapshots and data whose keys are missing. If the fetch refuses one
   of those, choose another.

3. Fetch the newest backup into an empty folder, or one that doesn't exist yet, outside
   `NIXIE_BACKUP_DIR` and `NIXIE_FILES_DIR`:

   ```bash
   nixie-backup fetch --to <backup_folder>
   ```

   Expect: a log line with `"event":"backup.fetched"`. To go back further, add
   `--data-snapshot <snapshot_id>` with the whole ID from the list. The fetch takes the keys that
   belong to that backup. By default it selects the newest complete pair.

4. Put your copy of the root key at `NIXIE_ROOT_KEY_PATH`, then [restore](#restore) from
   `<backup_folder>`.
5. Delete `<backup_folder>` once nixie runs on the restored store. It holds the keys beside the
   data.

Earlier releases kept only the newest keys. To fetch older data from those releases, use
`--data-snapshot`. The job first looks for the snapshot's original keys. If they're gone, it checks
whether the newest keys from those releases fit that snapshot. It can't recover words whose keys
those releases already removed.

When a fetch is cut short, the next one into the same folder refuses with `unfinished`. Delete
`<backup_folder>.partial`, or what the fetch left in a `<backup_folder>` that you made for it. Then
fetch again.

## Restore

A restore replaces the store with the backup's data and keys. You lose what nixie wrote since the
backup, and items you forgot can come back. A complete backup needs no keys from the live store.
Keep `nixie.db` and `keys.db` together. If the backup marks are missing or incompatible, choose a
complete backup.

When the backup holds `files`, the restore adds each file that the files folder lacks, and never
replaces or removes a file there. When you set `NIXIE_BACKUP_DIR` to the folder that nixie shares
with a backup job, the restore also removes the sets that wait there, because they are copies of the
store you replace. Before you confirm, copy out any set in the warning that you want to keep.

1. Stop nixie.
2. Run the restore without `--yes`, and read the warning it prints:

   ```bash
   nixie restore --from <backup_folder>
   ```

   Expect: a `warning:` line that says what the restore loses or brings back, then a line about the
   files it adds when the backup holds `files`, then a `warning:` line with the sets it removes when
   any wait in `NIXIE_BACKUP_DIR`, then `refused unconfirmed:` and the command with `--yes`. Nothing
   changes.

3. Run it again with `--yes`:

   ```bash
   nixie restore --from <backup_folder> --yes
   ```

   Expect: `restored <data_path> from <backup_folder>`.

4. Start nixie. It starts held: until you resume it, no task, timer, approval or send runs, and the
   conversation keeps your messages without an answer. For the reason, read
   [decision 0079](../decisions/0079-a-restored-store-starts-held.md).
5. Sign each device in again with a code from `nixie enrol-code`. The first start signed every
   device out, so a device that you signed out after the backup can't get back in.
6. Check that this is the time you want. You can
   [go forward to a later backup](#go-forward-to-a-later-backup) while you still have it.
7. To run the held work again, press **Resume nixie** in the banner the web client shows on every
   page, or run `nixie resume` on the host. To read what the restore cut first, run
   `nixie recovery`.

## Go forward to a later backup

You can restore any later backup you still have, even after you resume. Scheduled rotation can
remove older backups, so [fetch the one you want](#fetch-a-backup-from-storage) first. Stop nixie
and [restore](#restore) it over the current store. You lose any changes you made since the first
restore.

## Go back after an upgrade

Before starting an older release, even after a failed upgrade, stop nixie and copy every complete
`<data_path>.schema-*` folder to private storage away from the store. Verify the copies include both
`nixie.db` and `keys.db`. Leave the originals in place for rollback. Older releases can delete the
keys beside the store on startup. A new snapshot without its keys can't be restored.

When `nixie start` refuses a store because of the release you changed to, read how to go back in the
`wayBack` of its `nixie.start_refused` log line.

- **When it says that nothing in the store was changed:** start the release that the line names.
- **When it says that the store was upgraded:**

  1. Run the `nixie restore` command that it prints, with the release that printed it.

     Expect:
     `restored <data_path> from <copy_folder>; the store is as it was before the upgrade, with no new hold`.

  2. Start the release you had. A rollback adds no hold only when you use the exact copy the failed
     upgrade marked and the store's history hasn't advanced or changed. An earlier hold stays in
     force.

When the new release started, and turned out bad later, you can still go back to the copy from
before the upgrade. You then lose everything nixie wrote since the upgrade. These copies include the
store and keys but omit the separate files folder. Keep that folder in place.

Earlier releases removed `keys.db` from upgrade copies after a successful start. Leave such a copy
beside its store under its original name. The restore can use the keys that store still holds if its
history matches the copy and reaches at least as far. It can't reopen an item whose key you removed.
It always starts held. If the store is missing or incompatible, use a complete backup instead. A
newer copy missing `keys.db` won't restore.

1. List the copies by date, newest first:

   ```bash
   ls -lt <data_path>.schema-*[0-9]/nixie.db
   ```

   Take the folder on the first line, `<copy_folder>` below, whatever its number. A second copy at
   one version gets a number of its own at the end, so `nixie.db.schema-104-2` is newer than
   `nixie.db.schema-104`. Of two copies at one version with the same date, take the higher number.
   After a restore of older data, the newest copy can have a lower version than the others. When
   there is no copy, or the first line is older than your upgrade, the upgrade changed nothing in
   the store. In that case, stop nixie, start the release you had, and skip the steps below.

2. Stop nixie. With the new release, restore the copy:

   ```bash
   nixie restore --from <copy_folder> --yes
   ```

   Expect: `restored <data_path> from <copy_folder>`.

3. Start the release you had, sign in again, then check the time and resume nixie, as steps 6 and 7
   of [Restore](#restore) say.

If nixie starts held, the rollback didn't qualify for an immediate restart or the store was already
held. Start the release you had, sign in again when nixie asks for it, then check the time and
resume nixie, as steps 6 and 7 of [Restore](#restore) say.

## After a forget

Forget removes the item's keys from the live store. A conversation or tool result that repeated the
words keeps its own copy. Forget leaves backups and exports alone. A backup that was waiting or
uploading can still reach storage after you forget the item.

1. Let the job finish any waiting uploads. Check `nixie-backup snapshots` for copies in both
   repositories, including unfinished uploads and keys left without data.
2. Make a new backup, as [Back up](#back-up) says.

3. Make an empty folder for a trial restore. Restore the new backup into it without `--yes`, with a
   data path and a files folder of its own and no backup folder, so the restore never touches your
   live store or the sets that wait for your backup job. Use the root key for the backup as
   `<root_key_path>`. Keep `env -i` on both commands so a live configuration file can't override the
   trial paths:

   ```bash
   mkdir <trial_folder>
   env -i PATH="$PATH" NIXIE_DATA_PATH=<trial_folder>/nixie.db \
     NIXIE_FILES_DIR=<trial_folder>/files NIXIE_ROOT_KEY_PATH=<root_key_path> \
     nixie restore --from <new_backup_folder>
   ```

   Expect: `warning: there is no store at <trial_folder>/nixie.db`, then `refused unconfirmed:`.
   When the warning names your live store, stop, and fix the data path.

4. Run the same restore with `--yes`:

   ```bash
   env -i PATH="$PATH" NIXIE_DATA_PATH=<trial_folder>/nixie.db \
     NIXIE_FILES_DIR=<trial_folder>/files NIXIE_ROOT_KEY_PATH=<root_key_path> \
     nixie restore --from <new_backup_folder> --yes
   ```

   Expect: `restored <trial_folder>/nixie.db from <new_backup_folder>`.

5. Start nixie on the restored store with only the settings below. `env -i` leaves out the rest of
   your live settings, so the trial runs no model and serves no port. Your live nixie can keep
   running. Give your live `NIXIE_ROOT_KEY_PATH` as `<root_key_path>`:

   ```bash
   env -i PATH="$PATH" NIXIE_DATA_PATH=<trial_folder>/nixie.db \
     NIXIE_FILES_DIR=<trial_folder>/files NIXIE_ROOT_KEY_PATH=<root_key_path> \
     nixie start
   ```

   Expect: `running <trial_folder>/nixie.db`. The new backup restores, and opens with your root key.
   When it prints an error in place of that line, keep your older backups. Fix what the error names,
   delete `<trial_folder>`, and start again from step 2 with another new backup.

6. Press Ctrl+C to stop it. Expect: `stopped`. Then delete `<trial_folder>`, which holds a full copy
   of your store and its keys.
7. Check what you still need from older copies. Deleting the last copy is irreversible. To keep
   scheduled backups going while replacing both repositories, point the job at two empty ones, stage
   a backup and check that you can fetch and restore it before deleting the old repositories.
8. Delete unwanted copies from both repositories and any versions your storage provider retained.
   Include manual backups, fetched folders, exports and copies on other disks.
9. Check the [upgrade copies](#go-back-after-an-upgrade) beside the store. Stop nixie before
   removing obsolete copies. Leave the copy needed for an unfinished upgrade in place until you
   finish the upgrade or roll back.
