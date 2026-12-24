# Backup and restore

- **Decision records:** [0013](../../decisions/0013-host-encrypted-backups.md),
  [0017](../../decisions/0017-publish-numbers-are-snapshot-tags.md),
  [0079](../../decisions/0079-a-restored-store-starts-held.md)

nixie copies its store on a schedule and after each forget, and a separate job ships the copies
somewhere else, encrypted. The job keeps many copies of the data and only the newest keys, so words
you forgot can't be read from an old backup. A restore starts nixie held, with everyone signed out.
[Health and logs](health-and-logs.md) say when a backup is late.

## Shape

```mermaid
flowchart LR
  due["an hour, or tx.forget"] -->|wakes| stage[backups.stage worker]
  stage -->|copyStore| set[numbered set in the shared folder]
  set --> job[backup job]
  files[files folder, read-only] --> job
  job -->|history| data[(data repository)]
  job -->|newest only| keys[(key repository)]
  job -->|receipt| stage
  stage --> page[backups.read and health]
```

## Behaviours

| What v1 does                                                                                                                             | v2             | v1 test to carry across, or the reason for a change                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stages a set every hour, and has a setting that turns every backup off                                                                   | kept, built    | `it backs up every hour by default`                                                                                                                                  |
| Stages a set at once after a forget, even beside a set that waits                                                                        | kept, built    | `it stages a forget set as soon as a forgotten record commits, beside a set that waits`                                                                              |
| Defers a scheduled set while one waits, so a job that is down can't fill the disk                                                        | kept, built    | `it stages a scheduled set at once while no set waits, and reports the pass to onPass`, and its refusals                                                             |
| Stages a set when you ask, and refuses while one waits, while a restore waits for you, or with backups off                               | changed, built | The answer is `asked`, because an action can't copy a store. `it refuses with the sequence while a set is staged`                                                    |
| Stages under your pause, and never while a restore waits for you                                                                         | kept, built    | `it stages a scheduled set at start while a %s pause holds`, `it stages no forget set while a restore pause holds, and stages one after the resume`                  |
| Writes the marker after the copies reach the disk, and drops a set that has none                                                         | kept, built    | `it removes the copies and abandons the set when the copy fails before its marker, through %s`                                                                       |
| Takes up a marked set that a crash left without a row                                                                                    | kept, built    | `it keeps a set that holds its marker, and stages the row of one whose start crashed after the marker`                                                               |
| Withdraws a set staged before a forget, and tells the job by a floor                                                                     | kept, built    | `it withdraws a staged set that started before a finished erasure`, `it floors every set that exists when an erasure finishes, and none that stages after it`        |
| Leaves a withdrawn set's folder alone while the job reads it                                                                             | kept, built    | `it leaves a stale set staged while a pass of the job holds the staging lock`                                                                                        |
| Fails a set whose receipt is malformed or names another set, and keeps one whose receipt can't be read                                   | kept, built    | `it refuses a receipt that names another set, and fails the staged set with the receipt text`, `it keeps the set and its staged row when its receipt cannot be read` |
| Tells you once when a set fails, or when none is received for an interval                                                                | kept, built    | `it raises one notice for a failed receipt, however many passes follow it`                                                                                           |
| Says when a forget has reached the backups: off, pending, failed, complete or unknown                                                    | kept, built    | `it reads a forget as complete once a set that copied at its record published`, `it reads the failure of the newest set that covers the forget`                      |
| Fetches the newest pair back every 30 days and opens it, a day after a failure, and counts a day without an answer as one                | kept, built    | `it asks again 30 days after a passed check`, `it records a failed check when the job answers nothing for a day`                                                     |
| Doesn't tell you that the 30-day check failed                                                                                            | changed, built | A copy that doesn't open counts as a failed backup                                                                                                                   |
| The job encrypts, holds the credentials, keeps 24 hourly, 7 daily, 4 weekly and 6 monthly snapshots, and refuses one repository for both | kept, built    | `it reads both repos, and keeps 24 hourly, 7 daily, 4 weekly and 6 monthly data snapshots by default`, `it refuses one repository for both the data and the keys`    |
| Makes a repository that is missing, and never when the password is wrong                                                                 | kept, built    | `it creates a repository that does not exist, and opens one that does`, `it refuses a repository whose password is wrong, rather than creating another`              |
| The job keeps only the newest keys, prunes the rest and checks that before it reports success                                            | kept, built    | `it keeps the newest key snapshot alone and prunes the blob of every older one, while the data repo keeps both`                                                      |
| Removes nothing older until the set can no longer be withdrawn                                                                           | kept, built    | `it removes only its own snapshots when a finished erasure withdraws the set while its data snapshot writes`                                                         |
| Numbers each publish from the repositories, and fetches a matching pair                                                                  | kept, built    | `it counts from the highest publish number of either repo`, `it refuses with duplicate-publish when 2 data snapshots hold the key publish number`                    |
| Fetches older data that you name, when the newest keys fit it, and otherwise names data that does                                        | kept, built    | `it names the data snapshot with the highest publish number that the key vouches for when none has the key publish number`                                           |
| Fetches with read access alone, and picks again when a set lands meanwhile                                                               | kept, built    | `it lists and restores with no lock for a lock-free reader, and prunes with one`, `it picks again when a publish lands during the fetch`                             |
| Pairs snapshots that an older job wrote with no number                                                                                   | changed, built | v2 starts new repositories, and its job has always numbered                                                                                                          |
| Backs up by command from a running or a stopped nixie                                                                                    | kept, built    | v2's own tests move with the code                                                                                                                                    |
| Restores only with a confirmation, a whole copy and a stopped nixie                                                                      | kept, built    | `it refuses a restore without --yes, and says the data written since the backup is lost`                                                                             |
| Marks a restore that stopped halfway, and refuses to start                                                                               | changed        | v2 builds the restored store beside the old one and puts it in place with one rename, so no half exists                                                              |
| Holds all work after a restore, and ends each session and code                                                                           | kept, built    | [0079](../../decisions/0079-a-restored-store-starts-held.md). [Devices](devices-and-taps.md) owns the sessions                                                       |
| Tells the assistant when nixie was restored, and that it knows nothing after the copy                                                    | kept           | The [agent](agent.md) words it from the hold, and wakes nobody                                                                                                       |
| Lists the work to check after a restore, and still gives the list after you resume                                                       | kept           | [Threads](threads-and-triggers.md) stores it. `#recovery.read still gives the list after the resume`                                                                 |
| Keeps the files inside the backed-up database                                                                                            | changed        | v2 can keep them in a folder. The job reads that folder itself                                                                                                       |

## Contracts

### The feature

```ts
// The distribution
const backups = createBackups({
  everyMs: settings.backupEveryMs,
  staging: createFolderStaging({ folder: settings.backupDir }), // null: backups are off
  clock,
  copyStore: (folder) => copyStore(store, { folder, clock, ids }),
  readLineID: () => store.readLineID(),
  // for the 30-day check, which joins the pair in storePath and removes it
  openCopy: (folder) => checkStoreCopy(folder, { storePath, keyRing, sample: 20, ids, log }),
  listKeptFiles: files.listKept, // null when the files live in the store
  probeLacksFiles, // whether files that nixie keeps are gone from their folder
});
// backups.feature, backups.check for health, and backups.waiting for the notifier

await act('backups.stage', {});
// → { kind: 'asked' }, or refused: { code: 'set-waits', set: 41 }, 'off' or 'restore-waits'
await act('backups.read', {});
// → { state: 'on', lastReceivedAtMs, waiting: null, failure: null,
//     lastCheck: { outcome: 'opens', atMs }, forget: 'complete' }, or { state: 'off' }
```

```ts
// The backups module. It does no I/O of its own.
interface BackupsOptions {
  everyMs: number;
  staging: BackupStaging | null; // the one switch
  clock: Clock; // health counts from the start
  readLineID: () => Promise<string | null>; // the store's line of history, null before its first copy
  copyStore: (folder: string) => Promise<CopyMark>;
  // takenAtMs: from the mark in the copy itself. listKeptFiles is asked about that moment
  openCopy: (
    folder: string,
  ) => Promise<{ kind: 'opens'; takenAtMs: number } | { kind: 'broken'; reason: string }>;
  listKeptFiles: WiredReadPort<[{ savedBeforeMs: number }], readonly string[]> | null;
  probeLacksFiles: () => Promise<boolean>; // asked right after each copy
}

// Each event's subject is `backups.set`, by a random ID. An ask makes the subject that the next staged
// set takes.
type BackupEvents = {
  'backups.asked': {};
  'backups.staged': { set: number; logSeq: number; why: Manifest['why'] };
  'backups.received': { set: number; outcome: 'published' | 'failed'; failure: string | null };
  'backups.withdrawn': { set: number };
  'backups.checked': { outcome: 'opens' | 'broken' | 'no-answer'; reason: string | null };
};

// For the newest forget. Everything you forgot is out of the backups when the newest is.
// unknown: the worker's last look at the folder failed, or it hasn't looked since the start.
type ForgetInBackups = 'pending' | 'failed' | 'complete' | 'unknown';
```

The capabilities table gives `backups.stage` to you, the conversation and the host, whose command is
`nixie stage-backup`. It gives `backups.read` to you and the conversation.

### The folder that nixie and the job share

```text
<backup dir>/
  000000000042/
    manifest.json   which set this is, and the checksum of each copy
    nixie.db        the store without its keys
    keys.db         the keys
    complete        written last, once the rest is on the disk
    receipt.json    written by the job
  floor.json        the job publishes no set at or below this number
  job.lock          held by the job for a pass, and by nixie while it removes sets
  restore-check/    nixie's request for a fetch, in request.json
  restore-check-fetch/  the job's answer in answer.json, and the two databases it fetched in pair/
<files dir>/        the sealed files, which the job mounts read-only
```

```ts
// libs/backup-set: the names above, parseManifest, parseReceipt and parseFloor, and these. The
// backups module, the store's adapter and the job import it, and none imports another. The storage
// module imports it too, so a restore and a fetch ask one function whether keys fit.
interface CopyMark {
  copyID: string;
  logSeq: number; // the log position it holds
  lines: readonly { lineID: string; fromSeq: number }[]; // each restore starts a new line of history
}

interface Manifest extends CopyMark {
  format: 1;
  set: number;
  why: 'schedule' | 'forget' | 'asked';
  stagedAtMs: number;
  hasFilesFolder: boolean; // the job then ships that folder too
  lacksFiles: boolean; // the job then removes no older data
  copies: readonly { name: 'nixie.db' | 'keys.db'; bytes: number; sha256: string }[];
}

type Receipt = { format: 1; set: number } & (
  | { outcome: 'published'; publish: number }
  | { outcome: 'failed'; failure: string }
);

// The keys fit data that is no newer, when both were on one line at the data's position. Of two lines
// that start at one position, the later is the one the store went on.
pickPairIssue(data: CopyMark, keys: CopyMark); // → null | 'keys-older' | 'other-line'

// The adapter of the store's folder implements it.
interface BackupStaging {
  listSets: () => Promise<readonly { set: number; manifest: Manifest | null; receipt: string | null }[]>;
  // write makes the folder and its copies. The adapter measures them, and writes the marker last
  writeSet: (
    set: number,
    write: (folder: string) => Promise<Omit<Manifest, 'copies'>>,
  ) => Promise<void>;
  removeSet: (set: number) => Promise<'removed' | 'job-running'>;
  readFloor: () => Promise<number>; // 0 when there is none
  writeFloor: (set: number) => Promise<void>;
  askForFetch: (atMs: number) => Promise<void>;
  readAskedFetch: () => Promise<number | null>; // when the open request was made; a restart keeps it
  readFetched: (atMs: number) => Promise<Fetched | null>;
  clearFetch: () => Promise<void>;
}

type Fetched =
  | { kind: 'pair'; folder: string; fileNames: readonly string[] } // the names in the snapshot, no bytes
  | { kind: 'failed'; failure: string };
```

### The store's folder

```ts
// The store's adapter. Moved from the app, with the behaviour and the tests they have now.
copyStore(store, { folder, clock, ids }); // one consistent copy, while the store reads and writes
// io: the clock, the IDs and the log that the distribution chose
// The files too. listKeptFiles gives the ID of each file that the store keeps in the files folder
writeBackup(store, { folder, dataPath, filesDir, backupDir, rootKeyPath, listKeptFiles, ...io });
restoreBackup({ from, dataPath, filesDir, backupDir, rootKeyPath, isConfirmed, warn, ...io });
// → { kind: 'restored', isHeld } or { kind: 'refused', reason, detail }. backupDir: null when unset,
// here and for a backup.
// warn takes each line about what the restore loses or adds, also when it isn't confirmed

const upgrade = createUpgradeCopy(store, { dataPath, clock, ids });
upgrade.before; // for beforeUpgrade: copies the store beside itself
// Pass this as endUpgrade. At every good start it takes the keys out of each upgrade copy, and
// removes one that was cut short
upgrade.end;

startHeartbeat({ dataPath, clock, onError }); // → a stop that waits for its last write
readOutage(dataPath, nowMs);
```

The job is a program of its own, `nixie-backup`:

```sh
nixie-backup run                                    # publishes each set that waits, and answers a check
nixie-backup fetch --to <folder>                    # the newest pair
nixie-backup fetch --to <folder> --data-snapshot <id>  # older data, with the newest keys
```

A fetch writes the folder that `nixie backup --to` writes, so `nixie restore --from` takes either.

## One forget through the contracts

You forget a message at 10:02, while set 41, staged at 10:00, waits for a job that is down. The
forget commits at position 4182 and wakes the worker. Set 41 holds position 4170, so the worker
writes floor 41, withdraws the set and stages set 42 at 4183. `backups.read` says `pending`. The job
comes back at noon and never publishes 41. It writes the keys of 42, then the data, and reads the
floor after each. Then it removes the older keys, checks that they went, and leaves its receipt. The
worker records the receipt and removes the folder, and the forget reads as `complete`. An older data
snapshot still holds the sealed words, and no key for them exists anywhere.

## Constraints

### Staging a set

- The worker runs every minute and at each forget, with `runsWhileHeld: true`. It stages nothing
  while a hold with `kind: 'restored'` is on, because a new set would replace the only keys that fit
  the backup.
- A forget is due when `readLastForgetSeq()` is past the position of the newest set that wasn't
  withdrawn. The hourly expiry isn't a forget, and stages nothing.
- A failed set leaves its forget open, and the next scheduled set covers it. A failed set counts
  towards the interval, so a broken job costs one set an hour.
- A set's number is one above the highest of the sets nixie recorded, the sets in the folder, and
  the floor. Without the floor, a restore of an old copy would stop backups for good.
- The worker writes the floor before it removes a withdrawn set. While the job holds its lock, the
  folder stays until a later round. A receipt for a withdrawn set is removed and not recorded.
- A folder with no marker is removed. One with a marker and no record gets its record, when the last
  line in its manifest is the store's own.
- A set is removed only after its receipt is recorded.
- An ask is an event, so it survives a restart. The next set staged, for any reason, answers it.
- With backups off, nothing is staged, also after a forget.
- `backups.read` never reads the folder. The worker keeps in memory whether its last look worked.
- nixie never holds a credential of the storage.

### The job

- It works in this order: keys, floor, data, floor, take the `unfinished` tag off the data, thin out
  the data while removing the older keys and checking that they went, receipt. Nothing older goes
  before the last read of the floor passes, so a withdrawn set removes only its own two snapshots
  and leaves no receipt.
- Each data snapshot carries the tag `unfinished` until the last read of the floor passes. A job
  that fails or is killed can leave a tagged snapshot behind. No fetch takes that snapshot, by
  default or by name. Once the floor passes for a later set, the job removes the snapshot before it
  thins out the data.
- The job refuses with `no-folder` when the files folder isn't there, because a missing mount looks
  the same as a nixie with no files. A start makes the folder only while nixie keeps no files in it.
- It writes no first keys while the data repository holds a finished backup. Otherwise a mistyped
  address would get new keys, and the old ones would stay with nobody told. Unfinished data doesn't
  count, because withdrawing the first set can leave some at the right address with no keys.
- It ships nothing while the key repository holds keys whose store shares no line of history with
  the set, because they are the only keys to another nixie's backups. Two such stores can share the
  repositories when you install nixie again and start it before you restore, or when a second nixie
  has a copy of the settings. A restored store keeps its earlier lines, so its sets still replace
  the keys. The job looks again before it removes older keys, in case another nixie wrote its first
  keys meanwhile. Keys with no line in their tags count as another nixie's. The failure says to
  restore the newest of those backups, or to give both repositories new addresses to start afresh.
- The keys of a removed snapshot count as gone only when storage holds no pack that the key
  repository's index leaves out, because restic reports success when storage refuses to delete a
  pack. Until the keys go, each set fails, and its forget stays open. Leftover bytes of the data
  fail no set, because they are sealed.
- When the data fails after the keys were written, the job still removes the older keys, once the
  floor passes. The receipt says `failed`.
- It publishes a set only when its marker is there, its checksums match and its number is above the
  floor. When it can't read the floor, it publishes nothing.
- Each snapshot carries its publish number, log position and lines of history as tags.
- `job.lock` is a lock on the open file, which the system frees when its holder dies. The file being
  there means nothing.
- A fetch refuses data that the newest keys don't fit, and names data that they do. On any failure
  the folder stays marked as unfinished.
- The job leaves out names that end in `.partial`. It runs as nixie's user, because a set is
  readable by that user alone.
- nixie refuses to start when the files folder and the backup folder are one inside the other, or
  when either holds the store, or the root key file by its real path or as a hard link.

### Files that are missing

- `nixie backup` refuses and leaves no backup when a file that nixie keeps isn't in the files
  folder, whether nixie runs or not. The reason is `no-files-folder` when the folder itself isn't
  there, and `files-missing` when the folder lacks files or `NIXIE_FILES_DIR` is unset. A file you
  forget while the backup copies doesn't count.
- nixie starts even when files are missing. It never makes an empty folder in place of one that is
  gone.
- The health part `files` is a `dependency`. It isn't ready while a file that nixie keeps isn't in
  the files folder. Its reason gives the count and how to put the files back.
- A scheduled set is staged even when files are missing, so the job can take a forget to the backups
  once it finds the folder. The manifest then says `lacksFiles`. The job still publishes the set and
  removes the older keys, but it thins out no older data, because an older snapshot may hold the
  last copy of a file. Thinning out starts again with the first set staged after the files are back
  or forgotten.

### Folders you name

- `nixie backup` refuses a folder inside the shared folder with `folder-reserved`, because nixie
  removes sets from there, or does once you turn scheduled backups on. It refuses one inside the
  files folder in the same way, because the job would ship the backup's keys beside the data.
- `nixie export` refuses a file inside the files folder with `path-reserved`, because the job would
  ship the log in clear text.
- Each looks at the real path, with every link resolved, and writes to that same path.

### Restoring

- When a store is already there, the restore uses its newer keys, so what you forgot since the
  backup stays forgotten. On an empty host, it uses the newest keys that were published.
- A restore refuses data that is newer than the keys, or from a line that the keys never saw. So
  once you resume, you can't go back to data from the line you left. The refusal says to move the
  store aside first, and that what you forgot since then comes back.
- A restore adds the files that are missing, and never removes or replaces one.
- It takes the job's lock before it changes anything, and refuses with `job-running` when the job
  holds it. It clears the staged sets before the rename that puts the store in place, and keeps the
  floor. The warning names each set, because the shared folder may hold a copy of yours whose name
  has 12 digits, such as a date.
- It refuses a backup or a store inside the shared folder, because clearing the sets could remove
  it.
- It refuses the folders that the start refuses. When either folder is set, it also refuses while it
  can't find the root key, because it couldn't tell the key from a file. It doesn't open the key, so
  only the start refuses a wrong one.
- The first start after a restore runs `devices.sign-out-all` as the host, with
  `once: 'restored/<copy ID>'`, before the server answers an action. When it isn't done, the start
  stops. Every distribution does this through `endRestoredSessions` in
  [devices](devices-and-taps.md).
- Under that hold the assistant hears once of the restore, and threads stores the list to check.
- A restore from the copy that `<store>.upgrading` names removes the copy's mark, while the store is
  still on that copy's line and its log has no event that the copy lacks. The store starts as it
  was: not held, nobody signed out, no send counted as possibly gone. Every other restore keeps the
  mark.
- When the upgraded store itself still carried a mark, because no start had finished since its own
  restore, the copy keeps that mark apart, and putting the copy back brings it back.

### The 30-day check

- The job fetches the two databases and lists the names of the files. nixie opens the copy, reads 20
  sealed values, and checks that each file it kept from before the copy's `takenAtMs` is in the
  list.
- The job has a day to answer. When nixie restarts in that time, the day counts from the restart.
- A `broken` check and one with no answer make `backups.check` not ready, and put one item in
  `backups.waiting`, until a later check passes.

### Late and failed backups

- `backups.check` is a `dependency`. It isn't ready after two intervals with no set received,
  counted from the last one received or from the start, whichever is later.
- `backups.waiting` wakes on `backups.set`. It gives one item, at level `alert`, while a set has
  failed or none was received for an interval, and its `nextAtMs` is when that interval ends. The
  interval runs from the first set staged since the last one received, so a forget that replaces the
  waiting set doesn't restart the interval. The interval never starts before nixie did.
- A copy made with `nixie backup` counts for neither, and the file that recorded it goes.

### What arrives in the middle

| Arrives                | Staging a set                                                                                                | Publishing it                                                                                                 | A restore                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| a forget               | The set is withdrawn, and the next one stages at once                                                        | The job sees the floor and removes its own snapshots. A forget after the last read is covered by the next set | can't: nixie is stopped                                       |
| a pause                | goes on                                                                                                      | goes on                                                                                                       | can't                                                         |
| a crash or restart     | A set with no marker is dropped. One with a marker gets its record                                           | The set waits, and the job publishes it again under the next number                                           | The old store is there until one rename, and stages a new set |
| a silent service       | not touched                                                                                                  | The set waits. After an interval you hear once, and health shows it after two                                 | not touched                                                   |
| the same request twice | Before the copy, both are `asked` and one set is made. After it, the second is refused with the set's number | The job's lock lets one pass run at a time                                                                    | The lock refuses the second                                   |
| an older store         | A set of an older format is dropped at the start, and a new one staged                                       | The job publishes only a format it knows, and fails the receipt by name                                       | The next start copies it and upgrades it                      |

## Contracts shared with other pieces

| Contract                                                     | Owner                                             | Who relies on it                                              |
| ------------------------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------- |
| `wakesOn.forgets`, `readLastForgetSeq`                       | [events and forgetting](events-and-forgetting.md) | the backups worker                                            |
| The folder, its files and `pickPairIssue`                    | `libs/backup-set`                                 | the backups module, storage and its adapter, the job, recipes |
| Bytes that never change under their ID, and `files.listKept` | [files](files.md)                                 | the job, and the 30-day check                                 |
| `HealthCheck`, `Host.restoredFrom`                           | the [kernel](../../architecture/actions.md)       | `backups.check`, and the start                                |
| `WaitingSource`                                              | the module that notifies                          | `backups.waiting`, which has its shape and imports nothing    |
| `devices.sign-out-all`                                       | [devices and taps](devices-and-taps.md)           | the start, after a restore                                    |
| `threads.restored`, `threads.read-restored`                  | [threads](threads-and-triggers.md)                | the banner of a restored nixie                                |
| When a failed upgrade is put back                            | [stored shapes](stored-shapes.md)                 | `restoreBackup`                                               |

## Decisions

- **A separate job encrypts and ships the backups, and holds the credentials.**
  [0013](../../decisions/0013-host-encrypted-backups.md)
- **The publish number lives in the snapshots' tags.** The set's own number can go back after a
  restore. [0017](../../decisions/0017-publish-numbers-are-snapshot-tags.md)
- **A restored store starts held.** [0079](../../decisions/0079-a-restored-store-starts-held.md)

## Designer's calls and assumptions

- **The job reads the files folder itself.** Stored files are sealed and never change, so nixie
  copies none each hour, and every snapshot is whole. Turned down: a set that holds only the new
  files, which makes a restore gather many snapshots.
- **Backups are a feature.** They need only what any feature gets, plus ports that the distribution
  passes.
- **`backups.read` answers for the newest forget alone.** Turned down: a position for each forget,
  which a page would have to keep.
- **Putting back a failed upgrade is no restore.** Nothing ran on the new release, so nothing can
  have gone out twice. [0079](../../decisions/0079-a-restored-store-starts-held.md) holds the rule.
- **A copy runs beside the store, in three steps.** The store's own connection writes the line of
  history, a read-only one runs `vacuum into`, and a third moves the keys out of the copy. A copy of
  a 1 GB store took 3 to 5 seconds, too long to hold up every write.
- **The job's snapshot succeeds** when a file goes away from the files folder while restic reads it.
  restic leaves the file out.

## Accepted risks

- **Forgotten bytes stay in the store's write-ahead log until a copy under way ends.** The log can't
  be cleared while the copy reads it. nixie tries again, and the keys are gone at once.
- **A forget isn't in the backups until the job runs.** The page says `pending`, and health turns
  `degraded` after two intervals.
- **A restored nixie refuses to start when its sign-out failed, or its result expired after a year
  under the hold.** Its key gives the same answer at each start. The refusal says to back the store
  up and restore that backup, which loses nothing.
- **Two copies of one store that both run can remove each other's keys.** The job can't tell a
  second copy from a store that you restored from an older backup, which must replace the keys. The
  runbook says to give each its own repositories.
- **Storage that keeps deleted files keeps forgotten keys.** nixie can't see that, and says
  `complete`. The runbook says to turn that setting off for the keys.
- **The 30-day check reads the names of the files, and no bytes.** Only a fetch finds out that
  storage lost a file's bytes.
- **The job ships whatever folder `NIXIE_FILES_DIR` names for it.** It can't tell that the folder
  isn't nixie's own. When files are missing there, the 30-day check says so.
- **The job publishes a set whose files are missing from a folder that is there.** The receipt says
  `published`. Health is `degraded` meanwhile. Storage grows while each new set says `lacksFiles`.
- **The job thins out the data once when files go missing after nixie looked for them.** nixie looks
  right after it copies the store. The retention keeps its share of the older data, and the next set
  says `lacksFiles`.
- **The job removes unfinished data even when files are missing.** No fetch takes that data, though
  it may hold the only stored copy of a file.
- **A backup folder on the same disk is lost with the disk.** Only the job's repositories survive
  it.

## Builder decides

- The projection's columns, and how many sets one round handles.
- How the job is packaged, and which of v1's job files move unchanged.
- The wording of each reason, notice and refusal, and the names of internal functions and files.

## Out of scope

- Which storage the job writes to, how to look after its credentials, and the backups page.

## Build order

1. Move the backup, restore, upgrade copy and heartbeat code into the store's adapter with their
   tests, changing nothing.
2. Add `libs/backup-set`, and the lock, the cleared sets and the root key checks of a restore.
3. End the sessions after a restore, in the start too. A failed upgrade is put back with no hold
   since [stored shapes](stored-shapes.md), so keep that path and its tests.
4. Build the staging adapter and the backups module, on a stand-in for the job.
5. Port the job and `fetch`, then the 30-day check.

**Write these tests first:**

- `it numbers a set above the floor after a restore of an older copy`
- `it leaves one key snapshot that opens the newest data when a forget lands at each step`
- `it drops a set that another line of history staged`

## Done when

- [ ] A set goes from nixie through the real job into two repositories, comes back with `fetch`, and
      restores on an empty host. Every file opens.
- [ ] You forget a message. After the next receipt, no snapshot in either repository opens it, and
      `backups.read` says `complete`.
- [ ] A copy older than the floor is restored and resumed, and the next set is published.
- [ ] A restore is killed at each step. The next start opens the old store or the restored one,
      whole, and no session or code from the copy works.
- [ ] A failed upgrade is put back, and starts with no hold.
- [ ] An upgrade copy holds no key after the next good start.
- [ ] Every v1 test named above passes on v2.
