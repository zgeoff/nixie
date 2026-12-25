import type { CopyMark, Manifest } from '@heynixie/backup-set';

export interface Retention {
  readonly hourly: number;
  readonly daily: number;
  readonly weekly: number;
  readonly monthly: number;
}

// What a snapshot says of the copy in it, by its tags and its time.
export interface SnapshotMark extends CopyMark {
  // Counted up in storage, so it never goes back, as a set's own number does after a restore.
  readonly publish: number;
  readonly set: number;
  readonly why: Manifest['why'];

  // When nixie took the copy, in whole seconds, because restic takes no finer time.
  readonly takenAtMs: number;
}

export interface Snapshot {
  readonly snapshotID: string;

  // Null for a snapshot that this job didn't write.
  readonly mark: SnapshotMark | null;

  // Whether this job wrote it for a set that may still be withdrawn, or was cut short, so it is no
  // backup.
  readonly isUnfinished: boolean;

  // Where in the snapshot each file or folder is that it was taken of.
  readonly paths: readonly string[];
}

// What went wrong in storage, in words that hold no password and no address.
export class RepositoryError extends Error {
  override readonly name = 'RepositoryError';
}

// One encrypted repository of snapshots. Each call throws a RepositoryError when storage fails it.
export interface Repository {
  // Null when there is no repository. A wrong password throws.
  readonly readSnapshots: () => Promise<readonly Snapshot[] | null>;
  readonly create: () => Promise<void>;

  // Throws when there is no repository.
  readonly listSnapshots: () => Promise<readonly Snapshot[]>;

  // Each resolves to the new snapshot's ID. One that can't read all it was given leaves none, unless
  // its removal fails too.
  readonly writeFile: (path: string, name: string, mark: SnapshotMark) => Promise<string>;

  // Unfinished, because its set may still be withdrawn.
  readonly writePaths: (paths: readonly string[], mark: SnapshotMark) => Promise<string>;

  // Gives the snapshot another ID. Storage can refuse it with no error, so list the snapshots after it.
  readonly finishSnapshot: (snapshotID: string) => Promise<void>;

  // Removes their bytes too. Storage can refuse either with no error, so look at what is left after it.
  // One cut short can leave the bytes with no snapshot.
  readonly removeSnapshots: (snapshotIDs: readonly string[]) => Promise<void>;

  // Removes every byte that no snapshot holds, and can be refused in the same way.
  readonly prune: () => Promise<void>;

  // Whether storage still holds bytes that a removal gave up.
  readonly readHasLeftovers: () => Promise<boolean>;

  // Never removes the newest, whatever the clock says of its age.
  readonly removeOldSnapshots: (retention: Retention, newest: SnapshotMark) => Promise<void>;

  // Reads every byte back, and throws when one is damaged.
  readonly check: () => Promise<void>;

  // Writes what a folder of the snapshot holds into a folder of this machine.
  readonly restore: (snapshotID: string, folder: string, to: string) => Promise<void>;

  // The names of the files right in a folder of the snapshot.
  readonly listFileNames: (snapshotID: string, folder: string) => Promise<readonly string[]>;
}

export interface Repositories {
  // Keeps many copies of the data, sealed without its keys.
  readonly data: Repository;

  // Keeps the newest keys alone, so a forgotten key leaves every backup.
  readonly keys: Repository;
}
