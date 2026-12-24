# Backups

nixie copies its store on a schedule, and a job of its own ships each copy to storage somewhere
else, encrypted before it leaves the host. When you forget something, a new copy goes out soon
after, and the old keys go, so the forgotten words can't be read from an older backup. You do
nothing, and hear about backups only when one is late.

## Behaviours

| What v1 does                                                                                                                                              | v2      | Reason for a change                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------- |
| Backs up by command, from a running or a stopped nixie                                                                                                    | kept    |                                                                                                 |
| Stages a pair on a schedule, every hour by default: the data, and the keys in a file apart                                                                | kept    |                                                                                                 |
| Ships the pair from a separate job that holds the storage credentials. nixie holds none                                                                   | kept    | [0013](../../decisions/0013-host-encrypted-backups.md)                                          |
| Keeps a history of data snapshots, and only the newest keys                                                                                               | kept    |                                                                                                 |
| Stages a set soon after a forget, and tells you when the forget has reached the backups                                                                   | kept    |                                                                                                 |
| Withdraws a set that was staged before a forget                                                                                                           | kept    |                                                                                                 |
| Stages no scheduled set while one waits, so a job that is down can't fill the disk. A forget still stages one                                             | kept    | Only newer keys take a forgotten key out of storage                                             |
| Fetches the newest pair back every 30 days and checks that it opens. Tries a failed check again after a day, and counts a day with no answer as a failure | kept    |                                                                                                 |
| Holds all work after a restore until you resume                                                                                                           | kept    | [0079](../../decisions/0079-a-restored-store-starts-held.md)                                    |
| Stages nothing while a restore waits for you                                                                                                              | kept    | A new set could replace the only keys that fit the backup                                       |
| Lists what was running at the time of the backup, for you to check                                                                                        | kept    |                                                                                                 |
| Ends every session and code after a restore, so you sign in again with a code from the host                                                               | kept    |                                                                                                 |
| Lets you ask for a backup now                                                                                                                             | kept    |                                                                                                 |
| Reports a failed or late set in its health                                                                                                                | kept    | See [health](health.md)                                                                         |
| Tells you once when a set fails, or when none is received for an interval                                                                                 | kept    |                                                                                                 |
| Has a setting that turns scheduled backups off                                                                                                            | kept    |                                                                                                 |
| Keeps 24 hourly, 7 daily, 4 weekly and 6 monthly data snapshots, each a setting of the job                                                                | kept    |                                                                                                 |
| Refuses to keep keys and data in one repository                                                                                                           | kept    | The keys' repository holds one snapshot, so a forgotten key leaves every backup                 |
| Marks a set failed when its receipt is malformed or names another set                                                                                     | kept    |                                                                                                 |
| Clears half-written and abandoned sets after a restart                                                                                                    | kept    |                                                                                                 |
| Fetches a matching pair back by command, and refuses to restore an incomplete one                                                                         | kept    |                                                                                                 |
| Backs up files inside the database                                                                                                                        | changed | Files may live in a folder. The job reads that folder itself, read-only, so a set holds no file |
| Gives the assistant no tool for backups                                                                                                                   | changed | You can ask the assistant for a backup, and how the last ones went. A task can do neither       |

## In code

```ts
// The distribution. The backups design has every option.
const backups = createBackups({
  everyMs: settings.backupEveryMs,
  staging: createFolderStaging({ folder: settings.backupDir }), // null: backups are off
  copyStore: (folder) => copyStore(store, { folder, apart: 'keys' }),
  openCopy: (folder) => checkStoreCopy(folder, { keyRing, sample: 20 }),
  listKeptFiles: files.listKept, // null when the files live in the store
});
// backups.feature joins the features, backups.check the health checks,
// and backups.waiting the sources that notifications read
```

```ts
// Your page
await act('backups.read', {});
// → { state: 'on', lastReceivedAtMs, waiting: null, failure: null,
//     lastCheck: { outcome: 'opens', atMs }, forget: 'complete' }
await act('backups.stage', {}); // "Back up now" → { kind: 'asked' }, or refused: { code: 'set-waits', set: 41 }

// The forget dialog, and the list of what you forgot
await act('kernel.forget', { subject });
await act('backups.read', {}); // → { …, forget: 'pending' }, and 'complete' once the new keys are out

// The banner of a restored nixie
await act('threads.read-restored', {}); // → what was running when the copy was made, for you to check
```

The page puts `forget` into words:

| `forget`    | What you read                                                      |
| ----------- | ------------------------------------------------------------------ |
| `pending`   | Older backups still hold it. The next backup takes it out.         |
| `failed`    | The backup that would take it out failed, with the reason.         |
| `complete`  | No backup can open it any more.                                    |
| `unknown`   | nixie can't read its backup folder, so it can't tell.              |
| state `off` | nixie makes no backups. Copies you made by hand may still hold it. |

- The page says once, when backups are turned on, that no backup holds the root key, and that you
  can restore nothing without it.
- Your rules judge no scheduled backup. The deployment turned it on, and named where it goes.
- After a restore the page says that nothing is backed up until you resume.

**The storage is down for a day, and you forget a message in the middle of it.** Set 41 waits. The
forget withdraws it and stages set 42, and the page says `pending`. No other set is staged, so the
disk doesn't fill. After an hour you get one notice, and after two, health turns `degraded`. A
restart changes none of it: the set and its record are both on the disk. A pause changes nothing
either. When the storage is back, the job publishes set 42 alone, and the page says `complete`.

## Core designs it uses

- [Backup and restore](../core/backup-and-health.md): the whole machine. This feature adds a page.
- [Events and forgetting](../core/events-and-forgetting.md): a worker that wakes on a forget, and
  never on expiry.
- [Files](../core/files.md): stored bytes that never change, which the job reads.
- [Devices and taps](../core/devices-and-taps.md): the end of every session after a restore.
- [Thread steps](../core/thread-steps.md): the list of what was running.
- [Starting](../core/starting.md): `NIXIE_BACKUP_DIR` and `NIXIE_BACKUP_EVERY`.
