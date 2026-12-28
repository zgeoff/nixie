# Back up and restore a store

Let nixie [back itself up on a schedule](#back-up-on-a-schedule), or [back up by hand](#back-up)
before you move nixie to another disk. After you forget something,
[replace the backups you made by hand](#after-a-forget), because they still hold it. Run each
`nixie` command with the same `NIXIE_DATA_PATH`, `NIXIE_ROOT_KEY_PATH`, `NIXIE_FILES_DIR` and
`NIXIE_BACKUP_DIR` as `nixie start`, except in the trial restore in
[After a forget](#after-a-forget). Give that restore a data path and a files folder of its own, and
no backup folder.

When a `nixie` command can't go on, it prints `refused <reason>:` and the cause, and most refusals
then say what to do. When you leave out a setting that the command needs, or mistype its options, it
prints a line that starts with `usage:` instead. When `nixie start` refuses, look for the cause in
its output:

- For most wrong settings, read the `refused <reason>:` line.
- For a few wrong settings, such as `NIXIE_WAKE_AFTER` without a model, read the end of the `usage:`
  line. When that line names no cause, check that you set `NIXIE_DATA_PATH` and
  `NIXIE_ROOT_KEY_PATH`.
- For any other refusal, read the `reason` and `detail` of the `nixie.start_refused` log line.

## Back up

1. Run the backup, and name a folder that doesn't exist yet. Keep it out of `NIXIE_BACKUP_DIR`,
   where nixie removes old copies, and out of `NIXIE_FILES_DIR`, which the backup job sends to
   storage whole. The backup refuses both with `folder-reserved`.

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

nixie puts a copy of its store in a folder every hour, and at once after you forget something. A
separate program, `nixie-backup`, encrypts the copies with [restic](https://restic.net) and sends
them to storage. It keeps the store's keys in a repository apart from the data, and only the newest
keys. Once the job has sent the keys that nixie copied after you forgot something, no backup in
storage opens what you forgot. Until then, a backup in storage can still bring it back.

The [Compose](../guides/compose.md) and [Kubernetes](../guides/kubernetes.md) installs run both for
you, so do only steps 2 and 4 here, and give the job its settings as those guides say.

1. Build the job in a checkout of this repository, on a machine with Bun and restic. Where this
   runbook says `nixie-backup`, run `bun <checkout>/apps/backup-job/dist/main.js`.

   ```bash
   cd apps/backup-job && bun run build
   ```

   Expect: `dist/main.js`.

2. Make two empty places in your storage, one for the data and one for the keys. Turn off any
   setting that keeps deleted files, such as versioning, on the place for the keys. Otherwise the
   old keys stay, and they still open what you forgot.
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

| Setting for the job                                            | What it holds                                                |
| -------------------------------------------------------------- | ------------------------------------------------------------ |
| `NIXIE_BACKUP_DATA_REPOSITORY`                                 | The restic address of the data repository                    |
| `NIXIE_BACKUP_DATA_PASSWORD`                                   | Its password                                                 |
| `NIXIE_BACKUP_KEY_REPOSITORY`                                  | The restic address of the key repository                     |
| `NIXIE_BACKUP_KEY_PASSWORD`                                    | Its password                                                 |
| `NIXIE_BACKUP_RESTIC`                                          | The path of restic, when it isn't on the `PATH`              |
| `NIXIE_BACKUP_POLL_SECONDS`                                    | Seconds the loop waits between passes: 60 by default         |
| `NIXIE_BACKUP_KEEP_HOURLY`, `_DAILY`, `_WEEKLY` and `_MONTHLY` | How many backups of the data stay: 24, 7, 4 and 6 by default |

To move to other storage, give both repositories new addresses, then delete the old ones, because
the old keys still open what you forget from then on. Change both, because the job refuses to start
a new key repository while the data repository holds backups.

Give each nixie its own two repositories, also when one started as a copy of the other. The job
can't tell two copies of one store apart, so each would remove the other's keys.

When the key repository holds the keys of another nixie, or of a store you had before, the job sends
nothing, because new keys would replace the only ones that open those backups. The failure then
starts with `the key repository holds the only keys to`. Choose one:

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

   The list holds every snapshot, also one that the job never finished and one that the newest keys
   don't open. The fetch refuses both, so choose another when it does.

3. Fetch the newest backup into an empty folder, or one that doesn't exist yet, outside
   `NIXIE_BACKUP_DIR` and `NIXIE_FILES_DIR`:

   ```bash
   nixie-backup fetch --to <backup_folder>
   ```

   Expect: a log line with `"event":"backup.fetched"`. To go back further, add
   `--data-snapshot <snapshot_id>` with the whole ID from the list. You still get the newest keys
   sent to storage. They can be newer than the data snapshot.

4. Put your copy of the root key at `NIXIE_ROOT_KEY_PATH`, then [restore](#restore) from
   `<backup_folder>`.
5. Delete `<backup_folder>` once nixie runs on the restored store. It holds the keys beside the
   data.

When a fetch is cut short, the next one into the same folder refuses with `unfinished`. Delete
`<backup_folder>.partial`, or what the fetch left in a `<backup_folder>` that you made for it. Then
fetch again.

## Restore

A restore replaces the store and loses what nixie wrote since the backup. When the backup holds
`files`, the restore adds each file that the files folder lacks, and never replaces or removes a
file there. When you set `NIXIE_BACKUP_DIR` to the folder that nixie shares with a backup job, the
restore also removes the sets that wait there, because they are copies of the store you replace.
Before you confirm, copy out any set in the warning that you want to keep.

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
6. Check that this is the time you want. Soon after you resume, nixie sends a backup whose keys
   replace the ones in storage, and the backups from after the one you restored can never be opened
   again. To go to one of those, [go forward to it](#go-forward-to-a-later-backup) before you
   resume.
7. To run the held work again, press **Resume nixie** in the banner the web client shows on every
   page, or run `nixie resume` on the host. To read what the restore cut first, run
   `nixie recovery`.

With a store at the data path, the restore keeps that store's newer keys, so what you forgot since
the backup stays forgotten. Without one, you recover whatever the keys in the backup can open. If
you forgot something after nixie last copied those keys, it can come back.

## Go forward to a later backup

After a restore, you can still go to a backup that nixie took after the one you restored, until you
resume nixie. [Fetch it from storage](#fetch-a-backup-from-storage) into a folder first, then take
these steps:

1. Stop nixie, and move aside the store at `NIXIE_DATA_PATH`, with every file beside it whose name
   starts with the store's. nixie refuses a later backup while the restored store is in place.
2. [Restore](#restore) the backup that you fetched. What you forgot before nixie copied the newest
   keys in storage stays forgotten. Anything you forgot after that can come back, so forget it again
   once nixie runs.
3. Delete the files that you moved aside once nixie runs on the backup you wanted. They hold the
   keys beside the data.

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

When `nixie start` refuses a store because of the release you changed to, read how to go back in the
`wayBack` of its `nixie.start_refused` log line.

- **When it says that nothing in the store was changed:** start the release that the line names.
- **When it says that the store was upgraded:**

  1. Run the `nixie restore` command that it prints, with the release that printed it.

     Expect:
     `restored <data_path> from <copy_folder>; the store is as it was before the upgrade, with no new hold`.

  2. Start the release you had. Unless you had paused nixie, it runs its work again at once, and a
     send that waited goes out once.

When the new release started, and turned out bad later, you can still go back to the copy from
before the upgrade. You then lose everything nixie wrote since the upgrade. To go back:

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

When the restore says that nixie starts held, nixie ran or was restored after it took the copy, or
had not started since an earlier restore. Start the release you had, sign in again when nixie asks
for it, then check the time and resume nixie, as steps 6 and 7 of [Restore](#restore) say.

## After a forget

A forget erases the text and its keys from the live store. When nixie backs itself up on a schedule,
the job takes the keys out of storage too, the next time it runs. A backup you made by hand before
the forget, or fetched, holds both the text and the keys it had then, so your root key still opens
the text there. nixie never deletes such a folder. Replace your older ones yourself:

1. Make a new backup, as [Back up](#back-up) says.
2. Use `env -i` for both restores and the trial start. The file named by `NIXIE_CONFIG_PATH`
   overrides the trial paths and can make the restore delete sets waiting for your backup job. Give
   each command the path to your live root key file as `<root_key_path>`. Make a fresh folder
   outside your live folders and check the restore without `--yes`.

   ```bash
   mkdir <trial_folder> &&
   env -i PATH="$PATH" NIXIE_DATA_PATH=<trial_folder>/nixie.db \
     NIXIE_FILES_DIR=<trial_folder>/files NIXIE_ROOT_KEY_PATH=<root_key_path> \
     nixie restore --from <new_backup_folder>
   ```

   Continue only if you see `warning: there is no store at <trial_folder>/nixie.db` and then
   `refused unconfirmed:`. When the backup holds files, check that the line between them adds the
   files to `<trial_folder>/files`. Stop if it names another folder, or if a warning lists sets to
   remove.

3. Run the same restore with `--yes`:

   ```bash
   env -i PATH="$PATH" NIXIE_DATA_PATH=<trial_folder>/nixie.db \
     NIXIE_FILES_DIR=<trial_folder>/files NIXIE_ROOT_KEY_PATH=<root_key_path> \
     nixie restore --from <new_backup_folder> --yes
   ```

   Expect: `restored <trial_folder>/nixie.db from <new_backup_folder>`.

4. Start nixie on the restored store with only the settings below. `env -i` leaves out the rest of
   your live settings, so the trial runs no model and serves no port. Your live nixie can keep
   running.

   ```bash
   env -i PATH="$PATH" NIXIE_DATA_PATH=<trial_folder>/nixie.db \
     NIXIE_FILES_DIR=<trial_folder>/files NIXIE_ROOT_KEY_PATH=<root_key_path> \
     nixie start
   ```

   Expect: a log line with `"event":"nixie.running"` and `"dataPath":"<trial_folder>/nixie.db"`. You
   then know that the new backup restores, and opens with your root key. When nixie prints an error
   in place of that line, keep your older backups. Fix what the error names, delete
   `<trial_folder>`, and start again from step 1 with another new backup.

5. Press Ctrl+C to stop the trial.

   Expect: a log line with `"event":"nixie.stopped"`.

   Then delete `<trial_folder>`, which holds a full copy of your store and its keys.

6. You can't restore a deleted backup, so check that you no longer need anything that only an older
   backup holds. Then delete every backup you made before the forget, with each copy you keep
   elsewhere, such as on another disk or in offsite storage.
