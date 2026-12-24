# backups

nixie makes a copy of its store each hour and after each forget, and the backup job sends the copy
to storage. The "Backups" page shows how that goes, and a notice on every page says when it goes
wrong.

## Sub-features

- page: says when storage last received a backup, which copy waits, why the newest one failed, how
  the last check went, and whether a backup still holds what the user forgot.
- back-up-now: the button "Back up now" asks for a copy. nixie refuses while a copy waits for the
  job, and while a restore waits for the user.
- assistant: the user can ask for a backup, or how the backups are, in the conversation.
- notice: every page shows an alert with the link "See your backups" once a backup fails, is an hour
  late, or doesn't open. It goes once storage has the next backup.
- forget: the confirmation of a forget says that backups in storage hold the text until the next one
  goes out.
- restore: the user picks a backup by its time, and nixie comes back as it was then, paused. The
  page then says that nothing is backed up until the user resumes nixie, and the notice on every
  page warns which backups the resume ends. The warning goes after the resume.

## How a user reaches it

- Open `/backups`, the "Backups" link of the main navigation, or follow "See your backups" in the
  notice.
- Press "Forget" on a message, and read the line above "Forget for good".
- Restore on the host, with the backup job and `nixie restore`. The actions below run both.

## How to drive it

Start the test build with `NIXIE_VERIFY_BACKUPS=1`, or nixie makes no backup. `action ship-backup`
has the job send the copy that waits, and shows nixie the result at once. It needs restic on the
PATH. nixie stages its first copy as it starts:

```wringer
bun verify action ship-backup
bun verify browser goto /backups
bun verify browser click --role button --name 'Back up now'
bun verify browser snapshot --until-text 'has waited for the backup job'
```

To see the notice of a failed backup, ship the copy that waits to storage that refuses it. Go to any
page. Then press "Back up now", ship again, and read that the notice goes:

```wringer
bun verify action ship-backup --storage broken
bun verify browser goto /tasks
bun verify browser snapshot --until-text 'Backups have failed since'
```

To see the notice of a late backup, move the clock past the hour twice, and ship nothing:

```wringer
bun verify action advance-clock --minutes 61
bun verify browser snapshot --until-text 'has waited for the backup job'
bun verify action advance-clock --minutes 61
bun verify browser snapshot --until-text 'A backup has been late since'
```

To have the assistant ask for a backup and read how they are, queue its calls, then send a message:

```wringer
bun verify action script-reply --text 'A copy is on its way.' --backup
```

To restore, send a message, ship a copy, send another message, move the clock 61 minutes and ship
again. Pick a backup of the `data` repository by its `time` in `bun verify backups`, and pass its
`snapshotID` to `action restore-backup --snapshot <ID>`. Sign in again, because a restore signs
every browser out. Read which messages came back, then the page and the notice, and press "Resume
nixie".

To go forward again, restore a later backup before you press "Resume nixie". nixie refuses it, until
you add `--set-store-aside` to the command.

## Gotchas

- The first copy holds no message, because nixie stages it before you write one.
- `ship-backup` moves nixie's clock a minute, so nixie can stage the next copy right after it.
- A preview shows that backups are off, and so does `local` without `NIXIE_VERIFY_BACKUPS=1`.
- Storage is a folder on this disk, so you learn nothing here about a real storage provider.
