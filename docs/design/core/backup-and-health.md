# Backup, restore, health and logs

- **Decision records:** [0013](../../decisions/0013-host-encrypted-backups.md),
  [0017](../../decisions/0017-publish-numbers-are-snapshot-tags.md),
  [0079](../../decisions/0079-a-restored-store-starts-held.md)

nixie copies its store on a schedule and after each forget, and a separate job ships the copies
somewhere else, encrypted. The job keeps many copies of the data and only the newest keys, so words
you forgot can't be read from an old backup. Health tells you when a part of nixie isn't working,
and one log function carries every line that nixie writes. Each is a package, so every distribution
has all of it with a few lines of wiring.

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

| What v1 does                                                                                                                             | v2          | v1 test to carry across, or the reason for a change                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stages a set every hour, and has a setting that turns it off                                                                             | kept        | `it backs up every hour by default`                                                                                                                                  |
| Stages a set at once after a forget, even beside a set that waits                                                                        | kept        | `it stages a forget set as soon as a forgotten record commits, beside a set that waits`                                                                              |
| Defers a scheduled set while one waits, so a job that is down can't fill the disk                                                        | kept        | `it stages a scheduled set at once while no set waits, and reports the pass to onPass`, and its refusals                                                             |
| Stages a set when you ask, and refuses while one waits                                                                                   | kept        | `it refuses with the sequence while a set is staged`                                                                                                                 |
| Stages under your pause, and never while a restore waits for you                                                                         | kept        | `it stages a scheduled set at start while a %s pause holds`, `it stages no forget set while a restore pause holds, and stages one after the resume`                  |
| Writes the marker after the copies reach the disk, and drops a set that has none                                                         | kept        | `it removes the copies and abandons the set when the copy fails before its marker, through %s`                                                                       |
| Takes up a marked set that a crash left without a row                                                                                    | kept        | `it keeps a set that holds its marker, and stages the row of one whose start crashed after the marker`                                                               |
| Withdraws a set staged before a forget, and tells the job by a floor                                                                     | kept        | `it withdraws a staged set that started before a finished erasure`, `it floors every set that exists when an erasure finishes, and none that stages after it`        |
| Fails a set whose receipt is malformed or names another set, and keeps one whose receipt can't be read                                   | kept        | `it refuses a receipt that names another set, and fails the staged set with the receipt text`, `it keeps the set and its staged row when its receipt cannot be read` |
| Tells you once when a set fails, or when none is received for an interval                                                                | kept        | `it raises one notice for a failed receipt, however many passes follow it`                                                                                           |
| Says when a forget has reached the backups: off, pending, failed, complete or unknown                                                    | kept        | `it reads a forget as complete once a set that copied at its record published`, `it reads the failure of the newest set that covers the forget`                      |
| Fetches the newest pair back every 30 days and opens it, a day after a failure, and counts a day without an answer as one                | kept        | `it asks again 30 days after a passed check`, `it records a failed check when the job answers nothing for a day`                                                     |
| The job encrypts, holds the credentials, keeps 24 hourly, 7 daily, 4 weekly and 6 monthly snapshots, and refuses one repository for both | kept        | `it reads both repos, and keeps 24 hourly, 7 daily, 4 weekly and 6 monthly data snapshots by default`, `it refuses one repository for both the data and the keys`    |
| The job keeps only the newest keys, prunes the rest and checks that before it reports success                                            | kept        | `it keeps the newest key snapshot alone and prunes the blob of every older one, while the data repo keeps both`                                                      |
| Numbers each publish from the repositories, and fetches a matching pair                                                                  | kept        | `it counts from the highest publish number of either repo`, `it refuses with duplicate-publish when 2 data snapshots hold the key publish number`                    |
| Pairs snapshots that an older job wrote with no number                                                                                   | changed     | v2 starts new repositories, and its job has always numbered                                                                                                          |
| Backs up by command from a running or a stopped nixie                                                                                    | kept, built | v2's own tests move with the code                                                                                                                                    |
| Restores only with a confirmation, a whole copy and a stopped nixie                                                                      | kept, built | `it refuses a restore without --yes, and says the data written since the backup is lost`                                                                             |
| Marks a restore that stopped halfway, and refuses to start                                                                               | changed     | v2 builds the restored store beside the old one and puts it in place with one rename, so no half exists                                                              |
| Holds all work after a restore, and ends each session                                                                                    | kept        | [0079](../../decisions/0079-a-restored-store-starts-held.md). [Devices](devices-and-taps.md) owns the sessions                                                       |
| Lists the tasks that were running when the copy was made                                                                                 | kept        | The banner opens the running tasks and the sends that wait, which are reads that exist                                                                               |
| Keeps the files inside the backed-up database                                                                                            | changed     | v2 can keep them in a folder. The job reads that folder itself                                                                                                       |
| `/health/live` fails when the database can't be read                                                                                     | changed     | It fails when the store's thread has ended. A copy that keeps the store busy must not restart nixie                                                                  |
| `/health/ready` gives 503 when a required part fails, and 200 and `degraded` when a dependency does                                      | kept        | `it answers readiness with 503 while a readiness part is unready`                                                                                                    |
| Failing advice never changes the status                                                                                                  | kept        | `it answers readiness with 200 while an advisory part fails, with that part in the body`                                                                             |
| Cuts each check off after 2 seconds, and shows only an error's class                                                                     | kept        | `it reports a check that never settles as unready once the timeout passes`, `it reports a check that throws as unready with the error name alone`                    |
| Checks slow parts in the background, and counts one that hasn't run as failing                                                           | kept        | `it answers with the last report while a later check runs`, `it reports a part unready before its first check ends`                                                  |
| Warns at 90% disk, and when no set was received for two intervals                                                                        | kept        | `it reports unready at 90% full`                                                                                                                                     |
| Watches the sandbox host, the conversation's sandbox and failed turns                                                                    | kept        | The packages that know give the checks                                                                                                                               |
| Logs a part when it breaks, again when its reason changes, and once when it recovers                                                     | kept        | `it logs an unready part again when its reason changes`                                                                                                              |
| Answers anyone the whole report                                                                                                          | changed     | Browsers open the same address, so a stranger reads one word. You and the host command read the rest                                                                 |
| `nixie health` exits 0 only when ready, and `--live` asks about the process alone                                                        | kept        | `it prints the liveness report and exits 0 from health --live when the server is live`                                                                               |
| Writes one JSON line for each event, and drops a field that holds an object or a list                                                    | kept        | `it writes no field that holds an object or a list, such as a message's text or a tool's result`                                                                     |
| Has a lowest level that it writes, and leaves the level out of an info line                                                              | kept        | `it writes no event below the threshold`                                                                                                                             |

## Contracts

### Backups

```ts
// The distribution
const backups = createBackups({
  everyMs: settings.backupEveryMs, // null turns scheduled backups off
  staging: createFolderStaging({ folder: settings.backupDir }), // null with no folder: all of it is off
  copyStore: (folder) => copyStore(store, { folder, apart: 'keys' }),
  openCopy: (folder) => checkStoreCopy(folder, { keyRing, sample: 20 }), // for the 30-day check
});
// backups.feature, backups.check for health, backups.needsYou for the notifier

await act('backups.stage', {}); // → { set: 42 }, or refused { code: 'set-waits', set: 41 }
await act('backups.read', { forgetSeq: 4182 });
// → { state: 'on', lastReceivedAtMs, waiting: null, failure: null, lastCheck: { outcome: 'opens', atMs },
//     forget: 'complete' }
```

```ts
// The backups module. It does no I/O of its own.
interface BackupsOptions {
  everyMs: number | null;
  staging: BackupStaging | null;
  copyStore: (folder: string) => Promise<{ copyID: string; logSeq: number }>; // the position it holds
  openCopy: (folder: string) => Promise<{ kind: 'opens' } | { kind: 'broken'; reason: string }>;
  checkEveryMs?: number; // 30 days
  checkRetryMs?: number; // 24 hours, and how long an answer may take
}

// The adapter of the store's folder implements it.
interface BackupStaging {
  listSets: () => Promise<readonly { set: number; isWhole: boolean; receipt: string | null }[]>;
  writeSet: (set: number, copy: (folder: string) => Promise<Manifest>) => Promise<void>; // marker last
  removeSet: (set: number) => Promise<void>;
  writeFloor: (set: number) => Promise<void>;
  askForFetch: (atMs: number) => Promise<void>;
  readFetched: (atMs: number) => Promise<Fetched | null>;
  clearFetch: () => Promise<void>;
}

type Receipt = { format: 1; set: number } & (
  | { outcome: 'published'; publish: number }
  | { outcome: 'failed'; failure: string }
);

type BackupEvents = {
  'backups.staged': { set: number; logSeq: number; why: 'schedule' | 'forget' | 'asked' };
  'backups.received': { set: number; outcome: 'published' | 'failed'; failure?: string };
  'backups.withdrawn': { set: number };
  'backups.abandoned': { set: number };
  'backups.checked': { outcome: 'opens' | 'broken' | 'no-answer'; reason?: string };
};

type ForgetInBackups = 'off' | 'pending' | 'failed' | 'complete' | 'unknown';
```

### The folder that nixie and the job share

```text
<backup dir>/
  000000000042/
    manifest.json   format 1, the set, its log position, and the size and SHA-256 of each copy
    nixie.db        the store without its keys
    keys.db         the keys
    complete        written last, once the rest is on the disk
    receipt.json    written by the job
  floor.json        the job publishes no set at or below this number
  job.lock          held by the job while it publishes, and by a restore while it clears the sets
  restore-note.json which copy was restored, for the job's numbering
  restore-check/    nixie's request
  restore-check-fetch/  the job's answer, and the pair it fetched
<files dir>/        the sealed files, which the job mounts read-only
```

The job publishes `keys.db` to one repository, then `nixie.db` and the files folder as one snapshot
to the other. A fetch, by the job or by `nixie-backup fetch`, writes the same folder that
`nixie backup --to` writes, so `nixie restore --from` takes either.

### The store's folder

```ts
// The store's adapter. Moved from the app, with the behaviour and the tests they have now.
copyStore(store, { folder, apart: 'keys' }); // one consistent copy, by the store's own connection
writeBackup(store, { folder, filesDir, rootKeyPath }); // for nixie backup: copyStore, and the files
restoreBackup({ from, dataPath, filesDir, isConfirmed }); // for nixie restore
copyBeforeUpgrade(store); // for beforeUpgrade of openInstallation
startHeartbeat(dataPath, clock);
readOutage(dataPath);

// The store tells its state from memory, with no query.
store.readState(); // → 'open' | 'copying' | 'ended'

// The kernel's opened installation, so a start can end the copy's sessions once.
interface OpenedInstallation {
  // …existing fields
  restoredFrom: string | null; // the copy's ID, while the restore's hold is on
}
```

### Health

```ts
// The distribution. Each check comes from the package that knows the answer.
const health = createHealth({
  checks: [
    createStoreCheck(store), // required
    createDiskCheck({ paths: [dataPath, filesDir], fullPercent: 90 }), // dependency
    sandboxes.check, // dependency
    backups.check, // dependency
    running.check, // advice: failed turns
    createWorkCheck(ports.readStatus), // advice: the kernel's failing work and what it left out
  ],
  readStoreState: store.readState,
});
// health.feature joins the features. The web server and the host socket get health

health.isAlive(); // → false only when the store's thread has ended. /health/live
health.readStatus(); // → 'ready' | 'degraded' | 'unready'. /health/ready
await act('health.read', {});
// → { status: 'degraded', parts: [{ part: 'disk', isReady: false, reason: 'the data volume is 93% full' }] }
```

```ts
// The health module.
interface HealthCheck {
  part: string;
  weight: 'required' | 'dependency' | 'advice';
  everyMs?: number; // 30 seconds
  check: (signal: AbortSignal) => Promise<PartReport>;
}

// The reason is a sentence of the check's own. It never quotes an error, a page or a person.
type PartReport = { isReady: true } | { isReady: false; reason: string };
```

### Logs

```ts
context.log('mail.poll_failed', { account: 'acc-2k7d', status: 503 }, 'warn');
```

```text
{"time":"2027-03-02T10:15:00.000Z","event":"mail.poll_failed","level":"warn","feature":"mail","account":"acc-2k7d","status":503}
```

```ts
// The kernel module.
type Log = (event: string, fields?: LogFields, level?: 'debug' | 'info' | 'warn' | 'error') => void;
type LogFields = Readonly<Record<string, string | number | boolean | null>>;

// HostPlan, WorkerContext, AttemptContext and ServiceContext carry log. An adapter takes it as an option.

// libs/logger
const log = createLog({ write: writeStdout, clock, level: 'info' });
scrubLog(log, vault.scrubText); // cuts known secrets out of every string
toErrorFields(error); // → { error: 'TypeError', code: 'ECONNRESET' }, with no message
```

## One forget through the contracts

You forget a message at 10:02, while set 41, staged at 10:00, waits for a job that is down. The
forget commits at position 4182 and wakes the worker. Set 41 holds position 4170, so the worker
writes floor 41, withdraws the set and stages set 42 at 4183. `backups.read` says `pending`. The job
comes back at noon and never publishes 41. It writes the keys of 42, prunes the older keys, checks
that they went, writes the data and leaves its receipt. The worker records the receipt and removes
the folder, and the forget reads as `complete`. An older data snapshot still holds the sealed words,
and no key for them exists anywhere.

## Constraints

### Staging a set

- The worker runs every minute and at each forget, also under your pause. It stages nothing while a
  hold with `kind: 'restored'` is on, because a new set would replace the only keys that fit the
  backup.
- A forget is due when `readLastForgetSeq()` is past the position of the newest set that wasn't
  abandoned or withdrawn. The hourly expiry isn't a forget, and stages nothing.
- A failed set leaves its forget open, and the next scheduled set covers it. A copy that fails is
  tried again after a wait that doubles from a minute to an hour.
- A failed set counts towards the interval, so a broken job costs one set an hour.
- A set's number is one above the highest that nixie recorded or the folder holds.
- After it copies, the worker reads `readLastForgetSeq()` again. When a forget came in between, the
  set is withdrawn before its marker is written.
- The worker writes the floor before it removes a withdrawn set, by a rename.
- A set is removed only after its receipt is recorded.
- nixie never holds a credential of the storage, and the job never gets the root key.

### The job

- The job publishes a set only when its marker is there, its checksums match and its number is above
  the floor. It reads the floor again after the keys and after the data, and removes what it wrote
  when the set was withdrawn.
- When the job can't read the floor, it publishes nothing.
- A file in the files folder that goes away during a snapshot is no failure. A file the store lists
  and the fetched pair lacks fails the 30-day check, unless it was forgotten.
- nixie refuses to start when the backup folder is inside the files folder, or the other way round.

### Restoring

- When a store is already there, the restore uses its newer keys, so what you forgot since the
  backup stays forgotten. On an empty host, it uses the newest keys that were published.
- A restore adds the files that are missing, and never removes or replaces one.
- A restore takes the copy made before an upgrade, too. A test restores one after a refused upgrade.
- A restore clears the staged sets under the job's lock, and leaves a note of the copy it used.
- The first start after a restore ends every session before the server answers an action. It passes
  `once: 'restored/<copy ID>'`, so a later start under the same hold ends none.

### Health

- A part that hasn't been checked, or whose last answer is older than three of its intervals, isn't
  ready. So a loop that died can't leave a green light on.
- A check that throws or takes over 2 seconds isn't ready, and the reason is its error's class or
  the time. The next round of that check waits until the slow one ends.
- While the store is copying, its own check counts as ready.
- With backups off, their part is ready as advice, and its reason says they are off.
- The two public addresses answer the status word. The parts and reasons need a session, or the
  host.
- The Compose recipe asks `nixie health --live`, so a full disk or a late backup never restarts
  nixie.
- nixie writes `error` only for something a person should look at, so a deployment can watch for it.

### Logs

- No field holds words from you, a model, a tool, a page or another machine. IDs, counts, times,
  statuses, names of operations and error classes are fine.
- The story that writes the saved stores marks each such text with a word of its own. The check
  fails when that word is in a log line.
- Packages never call `console`. A lint rule refuses it outside `libs/logger` and an app's entry.
- The kernel adds `feature`, and logs each worker's first failure, each change of its reason's
  class, and its recovery.
- A line is written before the call returns, so a crash loses none.

### What arrives in the middle

| Arrives                | Staging a set                                                          | Publishing it                                                                 | A restore                                      | A health check                               |
| ---------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------- |
| a forget               | The set is withdrawn, and the next one stages at once                  | The job sees the floor, removes its snapshots and leaves no receipt           | can't: nixie is stopped                        | not touched                                  |
| a pause                | goes on                                                                | goes on                                                                       | can't                                          | goes on                                      |
| a crash or restart     | A set with no marker is dropped. One with a marker gets its row        | The set waits, and the job publishes it again under the next number           | The old store is still there, until one rename | Every part isn't ready until its first check |
| a silent service       | not touched                                                            | The set waits. After an interval you hear once, and health shows it after two | not touched                                    | cut off after 2 seconds                      |
| the same request twice | The second is refused with the number of the set that waits            | The job's lock lets one publish at a time                                     | The lock refuses the second                    | not touched                                  |
| an older store         | A set of an older format is dropped at the start, and a new one staged | The job publishes only a format it knows, and fails the receipt by name       | The next start copies it and upgrades it       | not touched                                  |

## Contracts shared with other pieces

| Contract                                                   | Owner                                             | Who relies on it                                              |
| ---------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------- |
| `wakesOn.forgets`, `readLastForgetSeq`, `ForgetResult.seq` | [events and forgetting](events-and-forgetting.md) | the backups worker, and the page after a forget               |
| The folder that nixie and the job share                    | the backups module                                | the backup job, the Compose recipe and the Kubernetes package |
| Bytes that never change under their ID                     | [files](files.md)                                 | the job, which reads the folder while nixie runs              |
| `HealthCheck` and `PartReport`                             | the health module                                 | the store, the sandboxes, the agent and backups               |
| `health.isAlive` and `health.readStatus`                   | the health module                                 | the [web server](web-server.md), and the host command         |
| `ports.readStatus`, which gives what `kernel.status` gives | the [kernel's actions](kernel-actions.md)         | the check of failing work                                     |
| `sandboxes.readHost`                                       | [built services](built-services.md)               | the sandboxes' check                                          |
| `WaitingSource`                                            | the module that notifies                          | `backups.needsYou`, one item while backups fail or are late   |
| `Log`                                                      | the kernel                                        | every package                                                 |
| Ending the sessions after a restore                        | [devices and taps](devices-and-taps.md)           | the distribution, at the start                                |

## What other pieces asked for

| Need                                                      | Answer                                                                                                                              |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| A copy of the store from a package, for a worker to call  | Provided as `copyStore(store, { folder, apart: 'keys' })`                                                                           |
| The files added since a set                               | Not needed. The job reads the folder, so `files.readSavedSince` has no caller and can go                                            |
| The full health report on the web server                  | Provided differently: `health.isAlive` and `health.readStatus` for the two addresses, and the operation `health.read` for the parts |
| The kernel's failures outside an action                   | Provided as `ports.readStatus`, beside the kernel's other ports                                                                     |
| After a forget, off, pending, failed, complete or unknown | Provided as `forget` in `backups.read`. `unknown` means that the backup folder can't be read                                        |
| A forget that a feature left out can't block              | Provided by [events and forgetting](events-and-forgetting.md)                                                                       |
| A sandbox host that answered once and went away           | Provided by `sandboxes.readHost`, whose last answer gets old                                                                        |

## Decisions

- **A separate job encrypts and ships the backups, and holds the credentials.**
  [0013](../../decisions/0013-host-encrypted-backups.md)
- **The publish number lives in the snapshots' tags.** The set's own number can go back after a
  restore. [0017](../../decisions/0017-publish-numbers-are-snapshot-tags.md)
- **A restored store starts held.** [0079](../../decisions/0079-a-restored-store-starts-held.md)
- **Scheduled backups are part of nixie before any feature is ported,** because lost data can't be
  put back.

## Designer's calls and assumptions

- **The job reads the files folder itself.** Stored files are sealed and never change, so nixie
  copies none each hour, and every snapshot is whole. Turned down: a set that holds only the new
  files, which makes a restore gather many snapshots. Also turned down: links to the files in the
  set, through which the job could change nixie's own copy.
- **Backups are a feature, and health is another.** Each needs only what any feature gets, plus
  ports that the distribution passes. Turned down: a kernel service, because nothing in the kernel
  needs either.
- **A health check runs as a worker of the health feature.** It gets the clock, the time limit and
  the back-off that every worker has. The answer is kept in memory, and its age shows a dead loop.
- **Liveness asks the store's adapter and runs no query.** A copy keeps the store's one connection
  busy, and a restart in the middle of it would help nobody.
- **An error's message never reaches the log.** It can quote a page or an address. The class and the
  code go in the line, and `kernel.status` keeps the reason for you. v1 logged the message.
- **You hear about a backup through the same list as an open card,** so one notice stands until a
  set is received.
- **Assumes a copy holds the store for a short time.** The builder times one of a 1 GB store. Over 2
  seconds, the adapter copies through a second connection that only reads, and no contract changes.
- **Assumes the job's snapshot of a folder that changes passes** when a file goes away under it. The
  builder checks how the job's tool reports that, and lists the files first when it counts as
  failed.

## Accepted risks

- **A forget isn't in the backups until the job runs.** The page says `pending`, and health turns
  `degraded` after two intervals.
- **A backup folder on the same disk is lost with the disk.** Only the job's repositories survive
  it.
- **A line with a message left out takes longer to understand.** The class, the code and the ID in
  the line lead to the reason in `kernel.status`.

## Builder decides

- The projection's columns, the format of the manifest and how many sets one round handles.
- How the job is packaged, and which of v1's job files move unchanged.
- The wording of each reason, notice and refusal.
- The names of internal functions, files and tests.

## Out of scope

- Which storage the job writes to, and how to look after its credentials.
- The backups page and the health page.
- Alert rules outside nixie.
