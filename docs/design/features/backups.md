# Backups

nixie copies its store every hour, and a separate job encrypts each copy and ships it to storage of
your choice. When you forget something, a new copy goes out soon after and the old keys go, so no
backup in storage can open what you forgot. You do nothing, and hear about backups only when one
fails or is late. One page shows how they are, and a fetch and a restore take you back to an earlier
hour.

## The whole feature in code

```ts
await act('backups.read', {});
// → { state: 'on', lastReceivedAtMs, waiting: { set: 42, stagedAtMs }, failure: null,
//     lastCheck: { outcome: 'opens', atMs }, forget: 'pending',
//     restoredCopyTakenAtMs: null, // NEW: when the copy that nixie was restored from was taken
//     waitsForResume: false, // NEW: whether a restore holds every copy back until you resume
//     notice: null } // NEW: what backups.waiting tells notifications
await act('backups.stage', {}); // → { kind: 'asked' }
```

```sh
nixie-backup run                                            # ships what waits, once
nixie-backup loop                                           # NEW: the same, every minute
nixie-backup snapshots                                      # NEW: the backups you can go back to
nixie-backup fetch --to <folder> [--data-snapshot <id>]     # brings one back
nixie restore --from <folder> --yes                         # puts it in place
```

`NIXIE_BACKUP_EVERY` sets how often nixie copies its store, such as `30m`. The default is an hour,
and `off` stops every copy, also after a forget. No rule judges a scheduled backup, because the
deployment turned it on and said where it goes. A task can neither read the backups nor ask for one.

## What changes from v1, and why

Three things are additions:

- You can ask the assistant for a backup, and how the last ones went.
- A page shows how the backups stand, beside the notice when one is late.
- `nixie-backup snapshots` lists the backups that you can go back to.

These work differently:

- **You read what the backups still hold before you forget something, and not after.** The
  confirmation says that backups in storage hold it until the next one goes out. What you lose is
  the line after the forget that said how that one went. The Backups page says it instead.
- **Files can live in a folder beside the store.** The job reads that folder itself, so an hourly
  copy holds no file bytes.
- **A failed 30-day check counts as a failed backup, and you hear of it.**
- **A restore takes effect in one step.** nixie builds the restored store beside the old one, then
  swaps them with one rename.
- **v2 starts two new repositories.** Its job reads no backup that v1 made.

Everything else stays as in v1. A builder could overlook these:

- A forget stages a copy at once, even while another waits. A scheduled copy waits until the last
  one is shipped, so a job that is down can't fill the disk.
- A pause stops no backup. After a restore, nothing is copied until you resume, because a new set of
  keys could replace the only ones that open the backup you came from.
- The job keeps 24 hourly, 7 daily, 4 weekly and 6 monthly copies of the data, and only the newest
  keys. It refuses to keep both in one repository.
- Every 30 days nixie has the job fetch the newest backup, and checks that it opens.
- After a restore, every page lists the tasks that were in the middle of something, each with a
  link.

## The detail

### How it's wired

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
'backups.stage': ['you', 'conversation', 'host'], // backups_stage, and `nixie stage-backup`
```

```ts
// NEW: the web module
export const backupsModule: WebModule = {
  name: 'backups',
  nav: [{ label: 'Backups', to: '/backups' }],
  needs: ['backups.read'],
  routes, // the page
  watches: [{ eventKindPrefix: 'backups.', operations: ['backups.read'] }],
  Notice: BackupNotice, // one line above every page while a backup has failed or is late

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
- `backups.read` answers from the database and from what the worker last saw. It never reads the
  backup folder, which can be slow or gone.
- `waitsForResume` is `true` while nixie waits for you after a restore. The page, the line before a
  forget and the assistant each need it, to say that nothing is backed up until you resume.
- `restoredCopyTakenAtMs` is `null` when nixie was never restored. A store that was put back after a
  failed upgrade counts as never restored. After a restore, `lastReceivedAtMs` is `null` until
  storage receives a backup, and `lastCheck` is `null` until nixie checks one. A copy is taken
  before it is sent, so a restored nixie can't know what storage received since.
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
- A restored nixie sets aside a failed backup or check from before its copy was taken, because it
  can't know what storage received since. When storage still fails, you see the failure again at the
  first backup after you resume. While the restore waits, the page doesn't say when storage last
  received a backup.
- After you resume, the page says "Storage has received no backup since nixie was restored. nixie
  was restored from a backup taken on 3 May at 09:12." That goes with the next backup. The last
  check says "nixie has checked no stored backup since it was restored. It checks the newest one
  every 30 days." until the next check. The Health page and the assistant read the same fields.
- While a restore waits for you, the page says that nothing is backed up until you resume, and so
  does the notice once a backup is late. The backup job isn't at fault then.
- The warning before a resume says "Do you want a later backup from storage instead? Restore it
  before you resume, as the backup guide says. Soon after you resume, nixie replaces the keys in
  storage, and the later backups there can never be opened again." A backup that you keep by hand
  still opens. "The backup guide" links to the [runbook](../../runbooks/backup-and-restore.md),
  which says how to move the restored store aside first. The notice shows it whole on every page
  while a restore waits, this one included, so the page doesn't repeat it.
- A backup turns late with no event, so the page and the notice read again each minute while the tab
  is visible.

### The notice, the notification and the line before a forget

- `BackupNotice` shows while `notice` isn't `null`. It says what is wrong and since when, and links
  to the page.
- It shows while `waitsForResume` is `true` too, with the warning before a resume. The banner with
  the **Resume** button is on every page, so the warning stands straight under the banner, above
  every other notice, and you read it before you press.
- With backups on, `nixie restore` prints the warning too, after the line that says nixie starts
  held. So does `nixie stage-backup`, when it refuses because a restore waits.
- The app says which notice stands first, because the order of its modules is the order of the bar,
  where Tasks comes before Backups. The notices of modules that it doesn't name follow in the bar's
  order:

  ```ts
  startWeb({
    modules: webModules, // in the bar's order
    notices: ['backups', 'tasks'], // NEW, optional. The modules whose notices come first, in order
  });
  ```

- The web shell draws each module's `Notice` (NEW) with its own lines above the page. A module's
  `Provider` sits outside the shell instead. A line there would push the box where you write below
  the edge of the window, and its link would load the whole app again.
- `backups.waiting` gives one item for the same trouble, however many copies fail, so your phone
  buzzes once. It opens the Backups page.
- You hear once a copy has waited one interval. Health turns `degraded` two intervals after the last
  backup that storage received.
- Every confirmation of a forget asks each web module what the forget will leave, through the built
  `describeForget`. This module answers from `backups.read`, and no other page reads that operation
  for a forget. It says that backups in storage hold what you forget until the next one goes out,
  and adds when the newest one failed or when nothing is backed up until you resume.
- With backups off it adds nothing. The confirmation's own sentence, that backups you've already
  made keep it until you delete them, covers the copies you made by hand.
- An app without this feature shows that sentence alone. So does the card on which the assistant
  asks you to forget something.

### The job

- `loop` makes a pass every minute, or at the interval you set in `NIXIE_BACKUP_POLL_SECONDS` (NEW
  in v2's job). It goes on after a failed pass, and ends between passes when it is told to stop.
  When the stop reaches restic too, the copy goes out later, and nixie hears of no failure. Compose
  uses the loop, because Compose has no schedule. The Pulumi component uses `run`.
- `snapshots` prints one line of JSON for each backup in both repositories, the data first and the
  oldest first: its ID, its time, its copy's number and why it was made. Give the ID of a data
  snapshot to `fetch`. `snapshots` leaves out each snapshot that `fetch` would refuse: one the job
  never finished, one that another program wrote, and one that the newest keys don't open.
- After a restore, the later backups you left behind stay in the list until the next backup goes
  out, because its keys replace theirs. To go forward again, restore a later one before you resume,
  as [the steps for going back](#going-back-to-an-earlier-time) say.
- Pick the hour to go back to by a snapshot's time, which is when nixie took the copy. The job gives
  restic that time, because a copy can wait for hours while storage is down. The job adds the copy's
  number and why it was made as tags (NEW).
- Give each nixie its own two repositories, as the [runbook](../../runbooks/backup-and-restore.md)
  says, because the job can't tell two copies of one nixie apart.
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

The newest keys open every older copy, so something you forgot since then stays forgotten. When you
move the restored store aside, the restore uses the backup's own keys. Anything you forgot after the
newest backup in storage then comes back, so forget it again.

The list says for each task whether a step was open and how many actions wait for an outcome. The
[tasks](tasks.md) web module draws it above every page through its own `Notice`, from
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

1. Add `notice` and `waitsForResume` to `backups.read`, and draw each module's `Notice` in the web
   shell, in the order that the app gives.
2. Add the web module: the page, the notice and the line before a forget.
3. Add `loop` and `snapshots` to the job. The [deployment](deployment.md) builds its image.
4. Add the list of tasks to check after a restore, in the web module of [tasks](tasks.md).
5. Pass `backups.waiting` to [notifications](notifications.md) when that feature lands.
6. Start the local nixie of `bun verify` with a backup folder, and add an action that has the job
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
- You ask to forget a message, and the confirmation says that backups in storage hold it until the
  next one goes out. You confirm, and the Backups page says `pending` in its own words. The job
  makes a pass, and the page says that no backup can open it.
- A copy is made, no job takes it, and the clock moves one interval on. Every page shows the notice,
  and it goes after the next pass.
