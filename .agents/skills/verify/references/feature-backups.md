# backups

nixie makes a copy of its store each hour and after each forget, and the backup job sends the copy
to storage. The user hears of it only when a backup fails or is late, and when they forget
something.

## Sub-features

- notice: every page shows a line above it once a backup fails, or once a copy has waited an hour
  for the job. The line goes when storage has the next backup.
- before-forget: the confirmation of a forget says that backups in storage hold the text until the
  next one goes out.
- after-forget: a line that starts with "Key backups:" stands where the forgotten thing was, and
  says whether a backup in storage still holds its key.
- stage: the user asks for a copy on the host with `nixie stage-backup`, or asks the assistant for
  one. nixie refuses while a copy waits for the job, and while a restore waits for the user.
- assistant: the user asks in the conversation how the backups are.
- restore: the user picks a backup from the job's list, and nixie comes back as it was then, paused.

## How a user reaches it

- Open any page while a backup has failed or is late.
- Press "Forget" on a message, a memory, a note or a file, read the confirmation, and press "Forget
  for good".
- Ask for a copy, list the backups and restore one on the host. The actions below run the commands
  for it.

## How to drive it

Start the test build with `NIXIE_VERIFY_BACKUPS=1`, or nixie makes no backup. `action ship-backup`
has the job send the copy that waits, and shows nixie the result at once. It needs restic on the
PATH. nixie makes its first copy as it starts.

To ask for a copy on the host, ship the one that waits first. nixie takes the first ask, and refuses
the second, because a copy already waits:

```wringer
bun verify action ship-backup
bun verify action stage-backup
bun verify action stage-backup
```

To see the notice of a failed backup, ship the copy that waits to storage that refuses it. Then move
the clock an hour for the next copy, ship again, and read that the notice goes:

```wringer
bun verify action ship-backup --storage broken
bun verify browser goto /tasks
bun verify browser snapshot --until-text 'nixie found a failed backup'
```

To see the notice of a late backup, move the clock past the hour and ship nothing:

```wringer
bun verify action advance-clock --minutes 61
bun verify browser snapshot --until-text 'had not uploaded within the backup interval'
```

To see both lines of a forget, send a message, then press its "Forget" and read the confirmation.
Press "Forget for good", and read that the key backups are pending. Then ship the copy, and read
that they are complete, with no reload.

To have the assistant ask for a backup and read how they are, queue its calls, then send a message:

```wringer
bun verify action script-reply --text 'A copy is on its way.' --backup
```

To restore, send a message, ship a copy, send another message, move the clock 61 minutes and ship
again. Pick a backup of the `data` repository from `bun verify backups`, which lists the older one
first, and pass its `snapshotID` to `action restore-backup --snapshot <ID>`. Sign in again, because
a restore signs every browser out. Read which messages came back, and press "Resume nixie" in the
banner.

To go forward again, restore a later backup before you press "Resume nixie". nixie refuses it, until
you add `--set-store-aside` to the command.

## Gotchas

- The first copy holds no message, because nixie makes it before you write one.
- `ship-backup` moves nixie's clock a minute, so nixie can make the next copy right after it.
- `bun verify backups` gives each backup the time the job shipped it on this machine's clock, which
  `advance-clock` never moves. Tell two backups apart by their `set`.
- A preview makes no backup, and neither does `local` without `NIXIE_VERIFY_BACKUPS=1`. The line
  after a forget then says that the key backups are off.
- Storage is a folder on this disk, so you learn nothing here about a real storage provider.
