# Backups

nixie copies its store on a schedule, and a job of its own ships each copy to storage somewhere
else, encrypted before it leaves the host. When you forget something, a new copy goes out soon
after, and the old keys go, so the forgotten words can't be read from an older backup. You do
nothing, and hear about backups only when one is late.

## Behaviours

| What v1 does                                                                                                                                              | v2      | Reason for a change                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| Backs up by command, from a running or a stopped nixie                                                                                                    | kept    |                                                                                                                           |
| Stages a pair on a schedule, every hour by default: the data, and the keys in a file apart                                                                | kept    |                                                                                                                           |
| Ships the pair from a separate job that holds the storage credentials. nixie holds none                                                                   | kept    | [0013](../../decisions/0013-host-encrypted-backups.md)                                                                    |
| Keeps a history of data snapshots, and only the newest keys                                                                                               | kept    |                                                                                                                           |
| Stages a set soon after a forget, and tells you when the forget has reached the backups                                                                   | kept    |                                                                                                                           |
| Withdraws a set that was staged before a forget                                                                                                           | kept    |                                                                                                                           |
| Stages no scheduled set while one waits, so a job that is down can't fill the disk. A forget still stages one                                             | kept    | Only newer keys take a forgotten key out of storage                                                                       |
| Fetches the newest pair back every 30 days and checks that it opens. Tries a failed check again after a day, and counts a day with no answer as a failure | kept    |                                                                                                                           |
| Holds all work after a restore until you resume                                                                                                           | kept    | [0079](../../decisions/0079-a-restored-store-starts-held.md)                                                              |
| Stages nothing while a restore waits for you                                                                                                              | kept    | A new set could replace the only keys that fit the backup                                                                 |
| Lists what was running at the time of the backup, for you to check                                                                                        | kept    |                                                                                                                           |
| Reports a failed or late set in its health                                                                                                                | kept    | See [health](health.md)                                                                                                   |
| Tells you once when a set fails, or when none is received for an interval                                                                                 | kept    |                                                                                                                           |
| Has a setting that turns scheduled backups off                                                                                                            | kept    |                                                                                                                           |
| Keeps 24 hourly, 7 daily, 4 weekly and 6 monthly data snapshots, each a setting of the job                                                                | kept    |                                                                                                                           |
| Refuses to keep keys and data in one repository                                                                                                           | kept    | The keys' repository holds one snapshot, so a forgotten key leaves every backup                                           |
| Marks a set failed when its receipt is malformed or names another set                                                                                     | kept    |                                                                                                                           |
| Clears half-written and abandoned sets after a restart                                                                                                    | kept    |                                                                                                                           |
| Fetches a matching pair back by command, and refuses to restore an incomplete one                                                                         | kept    |                                                                                                                           |
| Backs up files inside the database                                                                                                                        | changed | Files may live in a folder. A set holds the files added since the last one, where a manual backup copies the whole folder |

## In code

```ts
// the distribution
const keeping = createBackups({
  everyMs: HOUR_MS,
  checkEveryMs: 30 * DAY_MS, // how often a copy is fetched back and opened
  copyStore, // writes one consistent copy, data apart from keys
  staging: createFolderStaging({ folder: settings.backupDir }), // the folder the job shares
});
```

```ts
// The backups feature.
type BackupEvents = {
  'backups.staged': { sequence: number; copiedToSeq: number; reason: 'schedule' | 'forget' };
  'backups.received': { sequence: number; outcome: 'published' | 'failed' };
  'backups.withdrawn': { sequence: number };
  'backups.checked': { sequence: number; outcome: 'opens' | 'broken' | 'no-answer' };
};

const stage = kit.worker({
  name: 'stage',
  everyMs: MINUTE_MS,
  runsWhileHeld: true, // a pause doesn't stop backups. A restore does, below
  wakesOn: { forgets: true }, // NEW: today a worker must name each subject type it wakes for
  work: async (context) => {
    const due = await context.read(async (tx) => {
      const holds = await tx.readHolds();

      if (holds.some((hold) => hold.reason.kind === 'restored')) {
        return null;
      }

      // NEW: where the newest forget ended. The hourly clean-up of expired results is no forget
      const forgottenAtSeq = await tx.readLastForgetSeq();

      return pickDueSet(tx, forgottenAtSeq);
    });

    // copies outside any transaction, then notes the set in one
  },
});
```

```ts
// your page, and the forget dialog
await act('backups.read', {});
// → { lastPublishedAtMs, lastCheckedAtMs, waiting: null, failed: null, forgottenUpToSeq: 48120 }
await act('kernel.forget', { subject });
// → { erasedEvents: 3, …, seq: 48204 } // NEW: seq
```

- The staging folder is the whole contract with the job: a set, its manifest, a finished marker, and
  the receipt that comes back. The manifest names its version, because the job may be one release
  behind.
- A forget has reached the backups once a published set has `copiedToSeq` at or past the forget's
  `seq`. Until then the page says that older backups still hold it.
- The root key is in no set. The page says so once, when backups are turned on.
- The job ships keys before data, and checks that no forget withdrew the set before and after.
- Your rules judge no scheduled backup, as they judge no copy before an upgrade. The deployment
  turned it on, and named where it goes.

## Needs from the core

- **Kernel:** a worker that wakes on any forget, never on expiry, and learns only that it happened.
- **Kernel:** the log position of the newest forget, and the position each forget ended at.
- **Store:** the copy call that `nixie backup` uses, outside the app, so a worker can call it.
- **Files:** a list of the files added since a position, so a set doesn't copy the folder each hour.
- **Kernel:** read which holds are on, which it has.
- **Telling you:** a message of nixie's own, once for each failed or missing set.
