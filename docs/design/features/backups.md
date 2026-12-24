# Backups

nixie copies its store every hour, and a separate job encrypts each copy and ships it to storage of
your choice. When you forget something, a new copy goes out soon after and the old keys go, so no
backup in storage can open what you forgot. You do nothing, and hear about backups only when one
fails or is late. One page shows how they are, and a fetch and a restore take you back to an earlier
hour.

## The whole feature in code

```ts
// The app. Built, except notifications
const backups = createBackups({
  // null turns backups off
  source: createBackupSource(store, keyRing, { dataPath, backup, keptFolder }, deps),
  clock,
  listKeptFiles: files.listKept, // null when the files live in the store
});

features: [backups.feature];
health: createHealth({ clock, checks: [backups.check] });
// NEW, from the notifications feature: backups.waiting joins its sources
```

```ts
// Who may call what, in the app's table
'backups.read': ['you', 'conversation'], // the backups_read tool
'backups.stage': ['you', 'conversation', 'host'], // the backups_stage tool, and `nixie stage-backup`
```

```ts
await act('backups.read', {});
// → { state: 'on', lastReceivedAtMs, waiting: { set: 42, stagedAtMs }, failure: null,
//     lastCheck: { outcome: 'opens', atMs }, forget: 'pending',
//     notice: null } // NEW: what backups.waiting tells notifications
await act('backups.stage', {}); // → { kind: 'asked' }
```

```ts
// NEW: the web module
export const backupsModule: WebModule = {
  name: 'backups',
  nav: [{ label: 'Backups', to: '/backups' }],
  needs: ['backups.read'],
  routes, // the page
  watches: [{ eventKindPrefix: 'backups.', operations: ['backups.read'] }],
  Provider: BackupNotice, // one line above every page while a backup has failed or is late
};
```

```sh
nixie-backup run                                            # ships what waits, once
nixie-backup loop                                           # NEW: the same, every minute
nixie-backup snapshots                                      # NEW: the backups you can go back to
nixie-backup fetch --to <folder> [--data-snapshot <id>]     # brings one back
nixie restore --from <folder> --yes                         # puts it in place
```

No rule judges a scheduled backup, because the deployment turned it on and said where it goes. A
task can neither read the backups nor ask for one.

## What changes from v1, and why

- **You can ask the assistant for a backup, and how the last ones went.** v1 gave it no tool.
- **Files can live in a folder beside the store.** The job reads that folder itself, so an hourly
  copy holds no file bytes.
- **A failed 30-day check counts as a failed backup, and you hear of it.** v1 told nobody.
- **A restore never stops halfway.** nixie builds the restored store beside the old one, then swaps
  them with one rename.
- **Backups have a page.** v1 showed only the last good one, and the notice when one was late.
- **v2 starts two new repositories.** Its job reads no backup that v1 made.

Everything else stays as in v1. A builder could overlook these seven:

- A forget stages a copy at once, even while another waits. A scheduled copy waits until the last
  one is shipped, so a job that is down can't fill the disk.
- A pause stops no backup. After a restore, nothing is copied until you resume, because a new set of
  keys could replace the only ones that open the backup you came from.
- The job keeps 24 hourly, 7 daily, 4 weekly and 6 monthly copies of the data, and only the newest
  keys. It refuses to keep both in one repository.
- Every 30 days nixie has the job fetch the newest backup, and checks that it opens.
- After a restore, every browser is signed out, and you sign in with a new code from the host.
- After each forget, a line on the page where you forgot says how the backups stand.
- After a restore, every page lists the tasks that were in the middle of something, each with a
  link.

## A choice only you can make

**Should nixie notice two copies of itself that share one storage?** When you start a copy of a
nixie and both ship to the same repositories, each removes the other's keys. The job can't tell a
copy from a store that you restored on purpose. My pick is to leave it as a warning in the
[runbook](../../runbooks/backup-and-restore.md), because a guard would also stand in the way of a
real restore.

## The detail

### The operations

| Operation       | Input | Answer                                        | Refuses                                                                       | Card                                     |
| --------------- | ----- | --------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------- |
| `backups.read`  | `{}`  | `{ state: 'off' }`, or the state shown above  | never                                                                         | none, because it changes nothing         |
| `backups.stage` | `{}`  | `{ kind: 'asked' }`, and the copy comes later | `off`, `restore-waits`, or `set-waits` with the number of the copy that waits | "Back up now", when a rule of yours asks |

- `backups.stage` changes data, reaches nothing outside and widens nothing. Two asks before the copy
  is made give one copy.
- `backups.read` answers from the database and from what the worker last saw. It never reads the
  backup folder, which can be slow or gone.
- `notice` is `{ cause: 'failed' | 'late' | 'check', sinceMs }` or `null`. The function that decides
  `backups.waiting` decides it too, so the page and the notification can't disagree. The page can't
  work out "late" by itself, because it doesn't know the interval.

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

### The page

From top to bottom, the page shows:

1. When storage last received a backup, with the button "Back up now".
2. The copy that waits, since when, and why the newest one failed, when there is something to say.
3. When a stored backup was last checked, and whether it opened.
4. Whether what you forgot has left the backups:

   | `forget`   | What you read                                              |
   | ---------- | ---------------------------------------------------------- |
   | `pending`  | Older backups still hold it. The next backup takes it out. |
   | `failed`   | The backup that would take it out failed, with the reason. |
   | `complete` | No backup in storage can open it.                          |
   | `unknown`  | nixie can't read its backup folder, so it can't tell.      |

5. That no backup holds the root key, and that you can't restore without it.

- With backups off, the page says so, and that copies you made by hand may still hold what you
  forgot.
- While a restore waits for you, the page says that nothing is backed up until you resume.
- A backup turns late with no event, so the page and the notice read again each minute while the tab
  is visible.

### The notice, the notification and the line after a forget

- `BackupNotice` shows while `notice` isn't `null`. It says what is wrong and since when, and links
  to the page. A module's `Provider` sits outside the router, so the link is a plain one.
- `backups.waiting` gives one item for the same trouble, however many copies fail, so your phone
  buzzes once. It opens the Backups page.
- You hear after one interval with nothing received. Health turns `degraded` after two.
- After a forget, the page where you forgot reads `backups.read` once, and shows one line. It uses
  the words of the table above, or says that backups are off and that a copy you made may still hold
  it. The line shows for everything you can forget: a message, a note, a memory, an image, a moment,
  an account or a vault entry.

### The job

- `loop` makes a pass every minute, or as often as `NIXIE_BACKUP_POLL_SECONDS` says. It goes on
  after a failed pass, and ends between passes when it is told to stop. Compose uses it, because
  Compose has no schedule. The Pulumi component uses `run`.
- `snapshots` prints one line of JSON for each snapshot in both repositories, the data first: its
  ID, its time, its copy's number and why it was made. You give the ID of a data snapshot to
  `fetch`.
- Both start from the settings that `run` reads, and `snapshots` needs only read access.

### Going back to an earlier time

1. List the backups, and fetch the one you want into a folder.
2. To keep what came after it, make a copy with `nixie backup --to <folder>`, because the restore
   replaces the store.
3. Stop nixie, and restore from the folder that you fetched.
4. Start nixie. It is paused, and the assistant is told that it was restored and from when.
5. Sign in with a new code, check the listed tasks, and resume.

The newest keys open every older copy, so something you forgot since then stays forgotten.

The list says for each task whether a step was open and how many actions wait for an outcome. The
[tasks](tasks.md) web module draws it above every page through its own `Provider`, from
`threads.read-restored`, which is built. It goes when you resume, and the read still answers.

### What arrives in the middle

- **You forget something while storage is down.** Copy 41 waits. nixie withdraws it and makes copy
  42, and the page says `pending`. Nothing else is staged. When storage is back, the job ships copy
  42 alone, and the page says `complete`.
- **nixie or the job restarts.** The copy and its row are both on disk, so it goes out later. A copy
  that wasn't whole is dropped.
- **You press "Back up now" twice.** You get one copy, or `set-waits` once it is made.

## How it's built

The schedule, both operations, the health check, the job's `run` and `fetch`, and the restore are
built, with their tests. These steps are left:

1. Add `notice` to `backups.read`.
2. Add the web module: the page, the notice and the line after a forget.
3. Add `loop` and `snapshots` to the job. The [deployment](deployment.md) builds its image.
4. Pass `backups.waiting` to [notifications](notifications.md) when that feature lands.
5. Start the local nixie of `bun verify` with a backup folder, and add an action that has the job
   make one pass into a repository on disk.

Port these v1 tests:

- `backup-notice.test.tsx`, `format-forget-backup.test.ts` and `pause-banner.test.tsx` in
  `apps/web/src/components/`
- `apps/server/e2e/cli-backup-stage.test.ts` and `journey-backup-restore.test.ts`
- `apps/backup-job/src/fetch/read-snapshot-lines.test.ts`

These `bun verify` journeys prove it:

- You press "Back up now", and the page shows the copy that waits. You press again, and the page
  says that a copy already waits.
- You ask the assistant for a backup and how the last ones went. It answers what the page shows.
- You forget a message. A line under it says that older backups still hold it, and so does the
  Backups page. The job makes a pass, and the page says that no backup can open it.
- The clock moves past one interval with no job. Every page shows the notice, and it goes after the
  next pass.
