# Back up and restore a store

Back up the store before you move nixie to another disk, and on a schedule you choose. Run each
command with the same `NIXIE_DATA_PATH` as `nixie start`. Every command prints `refused <reason>:`
and what to do when it can't go on.

## Back up

1. Run the backup, and name a folder that doesn't exist yet. The command refuses a name that ends in
   `.partial`, and a folder beside the store whose name starts with the store's own name, such as
   `<data_path>.schema-3`, because nixie keeps those names for itself:

   ```bash
   nixie backup --to <backup_folder>
   ```

   Expect: `backed up <data_path> into <backup_folder>`, with the time the copy held writes.

2. Keep a copy of the root key file at `NIXIE_ROOT_KEY_PATH` somewhere safe, apart from the backup.
   The backup holds no root key, and opens only with that key.

A running nixie makes the copy itself, over its host socket, and pauses its writes until the copy
ends. On a large store, the assistant pauses for that long. A stopped nixie's store is copied by the
command.

The folder holds `nixie.db` and `keys.db`, and only you can open it. Each backup writes
`<data_path>.last-backup`, which records when it ran and into which folder.

## Restore

A restore replaces the store, and what nixie wrote since the backup is lost.

1. Stop nixie.
2. Run the restore without `--yes`, and read the warning it prints:

   ```bash
   nixie restore --from <backup_folder>
   ```

   Expect: a `warning:` line, then `refused unconfirmed`. Nothing changes.

3. Run it again with `--yes`:

   ```bash
   nixie restore --from <backup_folder> --yes
   ```

   Expect: `restored <data_path> from <backup_folder>`.

4. Start nixie. It starts held, and runs its work again once you resume it.

With a store at the data path, the restore keeps that store's newer keys, so what you forgot since
the backup stays forgotten. Without one, it uses the keys in the backup, and anything you forgot
after the backup comes back.
