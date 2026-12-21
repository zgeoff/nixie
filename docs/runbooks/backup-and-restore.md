# Back up and restore a store

Back up the store before you move nixie to another disk, and on a schedule you choose. Run each
command with the same `NIXIE_DATA_PATH`, `NIXIE_ROOT_KEY_PATH` and `NIXIE_FILES_DIR` as
`nixie start`. When a command can't go on, it prints `refused <reason>:` and the cause, and most
refusals then say what to do.

## Back up

1. Run the backup, and name a folder that doesn't exist yet:

   ```bash
   nixie backup --to <backup_folder>
   ```

   Expect: `backed up <data_path> into <backup_folder>`, with the time the copy held writes.

2. Keep a copy of the root key file at `NIXIE_ROOT_KEY_PATH` somewhere safe, apart from the backup.
   The backup holds no root key, and opens only with that key.

When nixie is running, it makes the copy itself over its host socket, and pauses its writes until
the copy ends. On a large store, the assistant pauses for that long. A running nixie copies the
files folder that `nixie start` has in `NIXIE_FILES_DIR`, and ignores the command's own
`NIXIE_FILES_DIR`. When nixie is stopped, the command copies the store, and copies the files folder
only when you set `NIXIE_FILES_DIR`.

The backup folder holds `nixie.db` and `keys.db`, and only the user who owns the store can open it.
When the backup copies the files folder, the backup folder also holds `files`, with each whole file
from the files folder. The backup leaves out each half-written file, whose name ends in `.partial`.
When the files folder doesn't exist yet, because nixie has kept no files, make an empty folder at
`NIXIE_FILES_DIR` before you back up. Each backup writes `<data_path>.last-backup`, which records
when it ran and into which folder.

## Restore

A restore replaces the store and loses what nixie wrote since the backup. When the backup holds
`files`, the restore adds each file that the files folder lacks, and never replaces or removes a
file there.

1. Stop nixie.
2. Run the restore without `--yes`, and read the warning it prints:

   ```bash
   nixie restore --from <backup_folder>
   ```

   Expect: a `warning:` line that says what the restore loses or brings back, then a line about the
   files it adds when the backup holds `files`, then `refused unconfirmed:` and the command with
   `--yes`. Nothing changes.

3. Run it again with `--yes`:

   ```bash
   nixie restore --from <backup_folder> --yes
   ```

   Expect: `restored <data_path> from <backup_folder>`.

4. Start nixie. It starts held: the conversation answers you, but no task, timer, approval or send
   runs. To run them again, press **Resume nixie** in the banner the web client shows on every page.
   For the reason, read [decision 0079](../decisions/0079-a-restored-store-starts-held.md).

With a store at the data path, the restore keeps that store's newer keys, so what you forgot since
the backup stays forgotten. Without one, it uses the keys in the backup, and anything you forgot
after the backup comes back.
