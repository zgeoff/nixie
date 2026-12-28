# backups

The user backs nixie up into a folder and restores one, with commands on the host. The client
mentions backups only when the user forgets something.

## Sub-features

- backup: `nixie backup` writes a folder that holds the whole store, while nixie goes on working.
- restore: the user picks a backup's folder, and nixie comes back as it was then, paused. The
  restore refuses a damaged backup and leaves the store as it was.
- before-forget: before you confirm, check for a warning that older backups may still hold the text.
- after-forget: check that the item disappears, and that no line offers to update a backup.

## How a user reaches it

- Run `nixie backup` and `nixie restore` on the host. The actions below run them for you.
- Press "Forget" on a message, a memory, a note, a file, a reminder, a skill or a rule, read the
  confirmation, and press "Forget for good".

## How to drive it

Both actions need the `local` target, because they run commands on nixie's host. To go back to an
earlier backup, send a message, and back nixie up. Keep the folder that the action returns:

```wringer
bun verify action post-message --text 'Are the plums ripe?'
bun verify action backup
```

Forget that message, and read the warning that restoring an older backup can bring it back. Send
another message, and back nixie up again. Then restore the first backup with
`bun verify action restore-backup --folder <folder>`, and run `bun verify sign-in`, because a
restore signs every browser out.

The first message should be back and the second absent. Check that nixie starts paused.

Restore the second folder over the first one, and sign in again. The first message should now say it
was forgotten, and the second should be readable. Press "Resume nixie" in the banner.

To restore as if on a new host, with no store in place, add `--set-store-aside`.

To see a refusal, delete `keys.db` from a copy of a backup's folder, and restore that copy. The
store should stay as it was.

## Gotchas

- After a successful restore, you lose the scripted model's request history and queued replies.
  Queue fresh replies and take the model down again if you need it offline.
