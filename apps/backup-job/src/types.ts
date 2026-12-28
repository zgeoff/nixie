import type { CopyMark, Manifest } from '@heynixie/backup-set';

export interface Retention {
  readonly hourly: number;
  readonly daily: number;
  readonly weekly: number;
  readonly monthly: number;
}

// What the tags of a snapshot say of the copy in it.
export interface SnapshotMark extends CopyMark {
  // Counted up in storage, so it never goes back, as a set's own number does after a restore.
  readonly publish: number;

  // Absent on older snapshots whose keys were replaced on every publish.
  readonly paired?: true;
  readonly set: number;
  readonly why: Manifest['why'];
}

export interface Snapshot {
  readonly snapshotID: string;

  // When it was written to storage, which can be long after nixie took the copy.
  readonly shippedAtMs: number;

  // Null for a snapshot that this job didn't write.
  readonly mark: SnapshotMark | null;

  // True until the job confirms the data snapshot is complete.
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

  // Unfinished until the job confirms that every file was read.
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
  readonly restore: (
    snapshotID: string,
    folder: string,
    to: string,
    file?: string,
  ) => Promise<void>;

  // The names of the files right in a folder of the snapshot.
  readonly listFileNames: (snapshotID: string, folder: string) => Promise<readonly string[]>;
}

export interface Repositories {
  // Keeps many copies of the data, sealed without its keys.
  readonly data: Repository;

  // Keeps the keys that open each retained backup.
  readonly keys: Repository;
}
