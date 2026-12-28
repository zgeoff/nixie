export interface HistoryLine {
  readonly lineID: string;

  // The first position of the log on this line.
  readonly fromSeq: number;
}

export interface CopyMark {
  readonly copyID: string;

  // The position of the log that the copy holds.
  readonly logSeq: number;

  // The lines of history the store was on, oldest first. Each restore starts a new one.
  readonly lines: readonly HistoryLine[];
}

export interface Manifest extends CopyMark {
  readonly format: 1;

  // Names to check against the upload before rotation. Older sets need the live files folder.
  readonly stagedFiles?: readonly string[];
  readonly set: number;
  readonly why: 'schedule' | 'forget' | 'asked';
  readonly stagedAtMs: number;

  // Whether nixie keeps its files in a folder, which the job must then ship too.
  readonly hasFilesFolder: boolean;

  // Whether files that nixie keeps were gone from their folder. The job then keeps every older
  // snapshot of the data, because one of them may hold the last copy.
  readonly lacksFiles: boolean;
  readonly copies: readonly {
    readonly name: 'nixie.db' | 'keys.db';
    readonly bytes: number;
    readonly sha256: string;
  }[];
}

export type Receipt = { readonly format: 1; readonly set: number } & (
  | { readonly outcome: 'published'; readonly publish: number }
  | { readonly outcome: 'failed'; readonly failure: string }
);

export type PairIssue = 'keys-older' | 'other-line';

export interface StagedSet {
  readonly set: number;

  // Null when the set was cut short, or is in a format that this release doesn't know.
  readonly manifest: Manifest | null;

  // The text the job wrote, or null while there is none.
  readonly receipt: string | null;
}

// A manifest before the staging has measured the copies it lists.
export type ManifestFacts = Omit<Manifest, 'copies'>;

// nixie's side of the folder it shares with the backup job.
export interface BackupStaging {
  // Every set in the folder, by number. It throws when a file there can't be read, so nobody takes a
  // set for one with no receipt.
  readonly listSets: () => Promise<readonly StagedSet[]>;

  // Hands over the path of a folder that doesn't exist yet, for the two copies. Then it adds the
  // checksum of each to the facts, and writes the marker last. A failure before the marker leaves no
  // set.
  readonly writeSet: (
    set: number,
    write: (folder: string) => Promise<ManifestFacts>,
  ) => Promise<void>;
  readonly removeSet: (set: number) => Promise<'removed' | 'job-running'>;

  // 0 when there is none.
  readonly readFloor: () => Promise<number>;
  readonly writeFloor: (set: number) => Promise<void>;
  readonly askForFetch: (atMs: number) => Promise<void>;

  // When the fetch that is still open was asked for, or null when none is.
  readonly readAskedFetch: () => Promise<number | null>;

  // The answer to the fetch asked for at that time, or null while there is none.
  readonly readFetched: (atMs: number) => Promise<Fetched | null>;
  readonly clearFetch: () => Promise<void>;
}

export type Fetched =
  | {
      readonly kind: 'pair';
      readonly folder: string;

      // The names in the snapshot, whose bytes the job leaves where they are.
      readonly fileNames: readonly string[];
    }
  | { readonly kind: 'failed'; readonly failure: string };

export type FetchAnswer = { readonly format: 1; readonly askedAtMs: number } & (
  | { readonly outcome: 'fetched'; readonly fileNames: readonly string[] }
  | { readonly outcome: 'failed'; readonly failure: string }
);
