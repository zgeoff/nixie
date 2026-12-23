# Backups

nixie copies its store on a schedule, and a job of its own ships each copy to storage somewhere
else, encrypted before it leaves the host. When you forget something, a new copy goes out soon
after, and the old keys go, so the forgotten words can't be read from an older backup. You do
nothing, and hear about backups only when one is late.

## Behaviours

| What v1 does                                                                               | v2      | Reason for a change                                                    |
| ------------------------------------------------------------------------------------------ | ------- | ---------------------------------------------------------------------- |
| Backs up by command, from a running or a stopped nixie                                     | kept    |                                                                        |
| Stages a pair on a schedule, every hour by default: the data, and the keys in a file apart | kept    |                                                                        |
| Ships the pair from a separate job that holds the storage credentials. nixie holds none    | kept    | [0013](../../decisions/0013-host-encrypted-backups.md)                 |
| Keeps a history of data snapshots, and only the newest keys                                | kept    |                                                                        |
| Stages a set soon after a forget, and tells you when the forget has reached the backups    | kept    |                                                                        |
| Withdraws a set that was staged before a forget                                            | kept    |                                                                        |
| Stages no second set while one waits, so a job that is down can't fill the disk            | kept    |                                                                        |
| Fetches the newest pair back now and then, and checks that it opens                        | kept    |                                                                        |
| Holds all work after a restore until you resume                                            | kept    | [0079](../../decisions/0079-a-restored-store-starts-held.md)           |
| Stages nothing while a restore waits for you                                               | kept    | A new set could replace the only keys that fit the backup              |
| Lists what was running at the time of the backup, for you to check                         | kept    |                                                                        |
| Reports a failed or late set in its health                                                 | kept    | See [health](health.md)                                                |
| Backs up files inside the database                                                         | changed | Files may live in a folder, so a set holds that folder's new files too |

## In code

```ts
// the distribution
const keeping = createBackups({
  everyMs: HOUR_MS,
  checkEveryMs: 7 * DAY_MS, // how often a copy is fetched back and opened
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
  'backups.checked': { sequence: number; opens: boolean };
};

const stage = kit.worker({
  name: 'stage',
  everyMs: MINUTE_MS,
  runsWhileHeld: true, // a pause doesn't stop backups. A restore does, below
  wakesOn: { erasures: true }, // NEW: today a worker hears only its own feature's kinds
  work: async (context) => {
    const due = await context.read(async (tx) => {
      const holds = await tx.readHolds();

      if (holds.some((hold) => hold.reason === 'kernel.restored')) {
        return null;
      }

      // NEW: the log position of the newest erasure of any feature's events
      const erasedAtSeq = await tx.readLastErasureSeq();

      return pickDueSet(tx, erasedAtSeq);
    });

    // copies outside any transaction, then notes the set in one
  },
});
```

```ts
// your page, and the forget dialog
await act('backups.read', {});
// → { lastPublishedAtMs, lastCheckedAtMs, waiting: null, erasedUpToSeq: 48120 }
await act('kernel.forget', { subject });
// → { erasedEvents: 3, …, erasedAtSeq: 48204 } // NEW: erasedAtSeq
```

- The staging folder is the whole contract with the job: a set, its manifest, a finished marker, and
  the receipt that comes back. The manifest names its version, because the job may be one release
  behind.
- A forget has reached the backups once a published set has `copiedToSeq` at or past the forget's
  `erasedAtSeq`. Until then the page says that older backups still hold it.
- The root key is in no set. The page says so once, when backups are turned on.
- The job ships keys before data, and checks that no forget withdrew the set before and after.
- Your rules judge no scheduled backup, as they judge no copy before an upgrade. The deployment
  turned it on, and named where it goes.

## Needs from the core

- **Kernel:** a worker that wakes when any subject is erased, and learns only that it happened.
- **Kernel:** the log position of the newest erasure, and the position a forget ended at.
- **Store:** the copy call that `nixie backup` uses, outside the app, so a worker can call it.
- **Files:** a list of the files added since a position, so a set doesn't copy the folder each hour.
- **Kernel:** read which holds are on, which it has.
