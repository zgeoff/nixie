import type { StandInAPI } from '../types.ts';

export type StandInCell = string | number | boolean | null;

export type StandInSheets = Readonly<Record<string, readonly (readonly StandInCell[])[]>>;

export interface StoredFile {
  readonly id: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  modifiedTime: string;

  // Moves on with every change.
  version: string;

  // The folder that it is in, or null for a file in none that you can see.
  parent: string | null;
  driveID: string | null;
  isOwned: boolean;
  isShared: boolean;
  isTrashed: boolean;
  canTrash: boolean;
  appProperties: Readonly<Record<string, string>>;
  sheets?: StandInSheets;
}

export type SeededFile = Partial<Omit<StoredFile, 'bytes' | 'modifiedTime' | 'version'>> & {
  readonly bytes?: Uint8Array;
  readonly text?: string;
};

// The Google Drive of every account.
export interface StandInDrive {
  readonly api: StandInAPI;

  // The first pages of each list that hold nothing and name a next one.
  readonly settings: { emptyPages: number };

  // Puts a file in the account's Drive, a text file at the top of My Drive unless the test says more,
  // and gives Google's ID of it.
  readonly seed: (account: string, file?: SeededFile) => string;
  readonly getFile: (account: string, id: string) => StoredFile;

  // Changes a file as somebody does in Google Drive, which gives it a new version.
  readonly change: (
    account: string,
    id: string,
    changes: Partial<Omit<StoredFile, 'id' | 'version'>>,
  ) => void;
  readonly listFiles: (account: string) => readonly StoredFile[];
  readonly readText: (account: string, id: string) => string;
}

export interface DriveState {
  // The files of each account, by their IDs.
  readonly files: Map<string, Map<string, StoredFile>>;
  readonly settings: { emptyPages: number };

  // The version and the time of the next change, which is a minute after the last.
  readonly makeChange: () => { readonly version: string; readonly modifiedTime: string };
}
