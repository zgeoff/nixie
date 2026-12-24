# Export the log

Export the log when you want to read everything nixie recorded with your own tools. The export is
one SQLite file that holds your whole log in clear text, so anyone who can open it can read all of
it. For a copy that nixie can start from, [back up the store](backup-and-restore.md) instead.

## Write the file

1. Check that nixie is running. The export goes through your rules, and only a running nixie judges
   them.
2. Run the export with the same `NIXIE_DATA_PATH` as `nixie start`, and name a file that doesn't
   exist yet, outside `NIXIE_FILES_DIR`. The user that runs nixie will own the file, because nixie
   writes it. When nixie runs in a container, give a path inside that container:

   ```bash
   nixie export --to <export_file>
   ```

   Expect: `nixie wrote <count> events to <export_file>, with each text decrypted.` The next 2 lines
   count the texts that are missing, and why. The last line says that the file is in clear text and
   readable by its owner only. If the command prints `refused` instead, see
   [When it refuses](#when-it-refuses).

3. Open the file with any SQLite tool. Each event is a row of the `events` table:

   ```bash
   sqlite3 <export_file> 'select at, kind, payload from events order by seq desc limit 20'
   ```

   Expect: the last 20 events, newest first.

For what each column holds, read
[Exporting the log](../architecture/event-log.md#exporting-the-log).

## When it refuses

A refusal reads `refused <reason>:` and the cause. These need more from you:

- `asked`: one of your rules asks before an export. Approve it in the web app, and nixie writes the
  file then.
- `denied`: one of your rules denies the export. Change that rule on the rules page, then export
  again. When the rule is added while an export runs, the finished file stays until nixie stops, and
  nixie then deletes it. Delete it yourself if you don't want to wait.
- `path-reserved`: nixie serves the folder you named, sends it to backup storage, or keeps the name
  for itself. Name another file, as the cause says.
- `path-exists` for a name that ends in `.partial`: an export that was killed can leave this file,
  which holds part of your log in clear text. Check that no export is running, delete the file, and
  export again.
- `unfinished`: the export takes longer than the command waits. nixie goes on with it, and
  `<export_file>` appears once it is whole.

## What the file leaves out

- Each secret you gave nixie, such as a token. Its row has `withheld` as its `payload_status`.
- The contents of your files, and the keys that open them. The log records each file's name and
  size.
- What you forgot before the export, and what nixie removed for its age or to save room. Its row has
  `erased` as its `payload_status`, the time in `erased_at`, and the reason in `erased_by`:
  `forget`, `expiry` or `dropped`.

When an old message quotes a secret, the export takes the secret out of the message, except for a
value shorter than 8 characters or a secret you have since removed. If you ever typed such a secret
in a message, forget that message before you export.

## After a forget

nixie can't change what it has already written to the file. The file can keep what you forget while
nixie is writing it, and keeps everything you forget later. Delete the file when you no longer need
it, with each copy you made.

A forget is best effort ([decision 0072](../decisions/0072-forget-is-narrow.md)). It leaves text
that the model wrote about what you forgot, and the export holds that text. In two rare cases, the
answer to an approval can also keep a copy of the forgotten words:

- the forget lands after an action you approved has run, and before nixie saves the answer;
- you edit the card before you approve it, and the edited action fails a check whose message quotes
  the item.
