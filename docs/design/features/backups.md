# Backups

nixie copies its store every hour, and a separate job encrypts each copy and ships it to storage of
your choice. When you forget something, a new copy goes out soon after and the old keys go, so no
backup in storage can open what you forgot. You do nothing, and hear about backups only when one
fails or is late, from a line above every page. A fetch and a restore take you back to an earlier
hour.

## The whole feature in code

```ts
await act('backups.read', {});
// → { state: 'on', lastReceivedAtMs, waiting: { set: 42, stagedAtMs }, failure: null,
//     lastCheck: { outcome: 'opens', atMs }, forget: 'pending',
//     notice: null } // NEW: the line above every page, or null

await act('backups.stage', {}); // → { kind: 'asked' }
```

```sh
nixie-backup run                                            # ships what waits, once
nixie-backup loop                                           # NEW: the same, every minute
nixie-backup snapshots                                      # NEW: the backups in storage
nixie-backup fetch --to <folder> [--data-snapshot <id>]     # brings one back
nixie restore --from <folder> --yes                         # puts it in place
```

`NIXIE_BACKUP_EVERY` sets how often nixie copies its store, such as `30m`. The default is an hour,
and `off` stops every copy, also after a forget. No rule judges a scheduled backup, because the
deployment turned it on and said where it goes. The assistant can read how the backups are and ask
for one. A task can do neither.

## What changes from v1, and why

- **You read that older backups hold something before you forget it.** The confirmation says so,
  because you can still change your mind there. The line after the forget stays too.
- **Files can live in a folder beside the store.** The job reads that folder itself, so an hourly
  copy holds no file bytes. v1 keeps everything in its databases.
- **A restore takes effect in one step.** nixie builds the restored store beside the old one, then
  swaps them with one rename, which the new store's files allow.
- **The assistant can read how the backups are and ask for one.** The core already works that way.
- **A failed 30-day check shows in the health report.** v1 only logs it. The core already works that
  way.
- **A restore uses the newer keys of a store that is in place, and refuses data that is newer than
  the keys.** What you forgot since the backup stays forgotten. The core already works that way.
- **v2 starts two new repositories.** Its store has another format, so its job reads no backup that
  v1 made.

Everything else stays as in v1. A builder could overlook these:

- A forget stages a copy at once, even while another waits. A scheduled copy waits until the last
  one is shipped, so a job that is down can't fill the disk.
- A pause stops no backup. After a restore, nothing is copied until you resume, because a new set of
  keys could replace the only ones that open the backup you came from.
- The job keeps 24 hourly, 7 daily, 4 weekly and 6 monthly copies of the data, and only the newest
  keys. It refuses to keep both in one repository.
- A restore checks both files of the backup before it changes anything, and refuses a damaged one.
- Every 30 days nixie has the job fetch the newest backup, and checks that both files are whole and
  that it opens. It does so between a restore and the resume too. A check that fails makes the
  backups part of the health report not ready, and puts no notice above the pages.
- A late or failed backup shows above every page. It never sounds your phone. Health reports a late
  one too.
- When you forget something, a line afterwards says how its backup stands.
- After a restore, every page lists the tasks that were in the middle of something, each with a
  link, beside the banner that says nixie is paused.

## The detail

### How it's wired

```ts
// The app. Built
const backups = createBackups({
  // null turns backups off
  source: createBackupSource(store, keyRing, { dataPath, backup, keptFolder }, deps),
  clock,
  listKeptFiles: files.listKept, // null when the files live in the store
  readZone, // NEW: your time zone, for the line on the Health page
});

features: [backups.feature];
health: createHealth({ clock, checks: [backups.check] });
```

```ts
// Who may call what, in the app's table
'backups.read': ['you', 'conversation'], // the backups_read tool
'backups.stage': ['you', 'conversation', 'host'], // backups_stage, and `nixie stage-backup`
```

```ts
// NEW: the web module
export const backupsModule: WebModule<'backups'> = {
  name: 'backups',
  needs: ['backups.read'],
  watches: [{ eventKindPrefix: 'backups.', operations: ['backups.read'] }],
  Notice: BackupNotice, // one line above every page while a backup has failed or is late
  AfterForget: ForgetBackupLine, // the line under a forget that is done. Both fields are NEW

  // the built hook, which speaks in the confirmation of every forget
  describeForget: async (_subject, read) => describeBackupsLeft(await read('backups.read', {})),
  // → { lines: [{ sentence: 'Backups in storage hold it until the next one goes out.', … }] }
};
```

### The operations

| Operation       | Input | Answer                                        | Refuses                                                                       | Card                                     |
| --------------- | ----- | --------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------- |
| `backups.read`  | `{}`  | `{ state: 'off' }`, or the state shown above  | never                                                                         | none, because it changes nothing         |
| `backups.stage` | `{}`  | `{ kind: 'asked' }`, and the copy comes later | `off`, `restore-waits`, or `set-waits` with the number of the copy that waits | "Back up now", when a rule of yours asks |

- `backups.stage` changes data, reaches nothing outside and widens nothing. Two asks before the copy
  is made give one copy.
- `nixie stage-backup` first records what the job answered, so it isn't refused for a copy that the
  job has just sent. The assistant's ask is refused until nixie next looks at the folder, within a
  minute.
- `backups.read` answers from the database and from what the worker last saw. It never reads the
  backup folder, which can be slow or gone.
- `notice` is `{ cause: 'failed' | 'late', sinceMs }` or `null`. The page can't work out "late" by
  itself, because it doesn't know the interval. A copy is late once it has waited one interval. One
  that a forget replaced is never late, because the job must not send it.

### What is stored

The table `backups_sets` holds one row for each copy: its number, where the log stood, and when it
was made, received and checked. The events hold no words of yours, and the reason for a failure is
sealed:

| Event               | When                                                     |
| ------------------- | -------------------------------------------------------- |
| `backups.asked`     | you, the assistant or the host asked for a copy          |
| `backups.staged`    | a copy is whole and waits for the job                    |
| `backups.received`  | the job answered: `published`, or `failed` with a reason |
| `backups.withdrawn` | a forget came after the copy, so it must not go out      |
| `backups.checked`   | the 30-day check ended: `opens`, `broken` or `no-answer` |

### What the web client shows

- **`BackupNotice`** shows above every page while `notice` isn't `null`, until storage receives a
  backup. It says "nixie found a failed backup at 3 May, 09:12. nixie keeps its data, and the next
  backup tries again within the backup interval." or "nixie found at 3 May, 09:12 that a backup had
  not uploaded within the backup interval. Check that the backup job runs."
- The web shell draws each module's `Notice` (NEW) with its own lines above the page, in the order
  of the bar. A module's `Provider` sits outside the shell instead. A line there would push the box
  where you write below the edge of the window.
- A backup turns late with no event, so the notice reads again each minute while the tab is visible.
- **Before a forget,** the confirmation says that backups in storage hold it until the next one goes
  out, through the built `describeForget`. With backups off the module adds nothing there, and the
  confirmation's own sentence covers the copies you made by hand.
- **After a forget,** `ForgetBackupLine` stands where the thing was. It reads `backups.read`:

  | `forget`      | What you read                                                                                          |
  | ------------- | ------------------------------------------------------------------------------------------------------ |
  | (backups off) | Key backups: off. nixie stages no backup, so a backup copied before the forget still holds the record. |
  | `pending`     | Key backups: pending. The next backup job run removes the old key, within the backup interval.         |
  | `failed`      | Key backups: failed, with the reason. The next scheduled backup set removes the old key again.         |
  | `complete`    | Key backups: complete. No key backup holds the record's key.                                           |
  | `unknown`     | Key backups: unknown. nixie could not read the backup state, and the forget still finished.            |

- The [Health](health.md) page says when the last good backup was, or that none has reached storage
  yet. `backups.check` writes that line, with the time in your time zone, which it gets from
  `readZone` (NEW).
- After a restore, the banner with the **Resume** button is on every page, with the list of tasks
  that the [tasks](tasks.md) web module draws. The [runbook](../../runbooks/backup-and-restore.md)
  says what a resume does to the later backups.

### The job

- `loop` makes a pass every minute, or at the interval you set in `NIXIE_BACKUP_POLL_SECONDS`. It
  goes on after a failed pass, and ends between passes when it is told to stop. When the stop
  reaches restic too, the copy goes out later, and nixie hears of no failure. Compose uses the loop,
  because Compose has no schedule. The Pulumi component uses `run`.
- `snapshots` prints one line of JSON for each snapshot in both repositories, the data first: its
  ID, its time, its copy's number, why it was made and its publish number. Give the ID of a data
  snapshot to `fetch`, which refuses one that the job never finished and one that the newest keys
  don't open.
- A snapshot's time is when the job shipped it. The number and the reason come from its tags.
- Give each nixie its own two repositories, as the [runbook](../../runbooks/backup-and-restore.md)
  says, because the job can't tell two copies of one nixie apart.
- `fetch` takes an empty folder, or one that doesn't exist yet. It works inside an empty one, which
  can be a mounted disk.
- `loop` and `snapshots` start from the settings that `run` reads, and `snapshots` needs only read
  access.

### Going back to an earlier time

1. List the backups, and fetch the one you want into a folder.
2. To keep what came after it, make a copy with `nixie backup --to <folder>`, because the restore
   replaces the store.
3. Stop nixie, and restore from the folder that you fetched.
4. Start nixie. It is paused, and the assistant is told that it was restored and from when.
5. Sign in with a new code, and check the listed tasks.
6. Check that this is the time you want, then resume. The first backup after that replaces the keys.
   The backups that nixie took after the one you restored then never open again. Until then, you can
   fetch one of those and restore it. Move the restored store aside first, with every file whose
   name starts with the store's, because nixie refuses a later backup while that store is in place.

The core's [backup and restore](../core/backup-and-health.md#restoring) sets which keys a restore
uses and which backups it refuses.

The list of tasks says for each whether a step was open and how many actions wait for an outcome.
The [tasks](tasks.md) web module draws it, from `threads.read-restored`, which is built. It goes
when you resume, and the read still answers.

### What arrives in the middle

- **You forget something while storage is down.** Copy 41 waits. nixie withdraws it and makes copy
  42, and the line after the forget says that it is pending. Nothing else is staged. When storage is
  back, the job ships copy 42 alone, and `backups.read` says `complete`.
- **nixie or the job restarts.** The copy and its row are both on disk, so it goes out later. A copy
  that wasn't whole is dropped.
- **You run `nixie stage-backup` twice.** You get one copy, or `set-waits` once it is made.

## How it's built

The feature and its job are built, with their tests, and `bun verify` starts a local nixie with a
backup folder and a job that ships into a repository on disk. Two pieces are left to other features.
The web module of [tasks](tasks.md) draws the list of tasks to check after a restore. The page in
[health](health.md) draws the line that `backups.check` already writes. The
[deployment](deployment.md) builds the job's image.

`backups.waiting` is built too, and nothing uses it.

These v1 tests are ported:

- `backup-notice.test.tsx`, `format-forget-backup.test.ts` and `pause-banner.test.tsx` in
  `apps/web/src/components/`
- `apps/server/e2e/cli-backup-stage.test.ts` and `journey-backup-restore.test.ts`
- `apps/backup-job/src/fetch/read-snapshot-lines.test.ts`

These `bun verify` journeys prove it:

- You run `nixie stage-backup` twice, and the second says that a copy already waits.
- You ask to forget a message, and the confirmation says that backups in storage hold it until the
  next one goes out. You confirm, and the line says that the backup is pending. The job makes a
  pass, and the line says that no key backup holds the key.
- A copy is made, no job takes it, and the clock moves one interval on. Every page shows the notice,
  and it goes after the next pass.
