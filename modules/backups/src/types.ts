import type { BackupStaging, CopyMark, Manifest } from '@heynixie/backup-set';
import type { Clock, SubjectRef, WiredReadPort } from '@heynixie/kernel';

export type OpenedCopy =
  | {
      readonly kind: 'opens';

      // From the mark in the copy itself.
      readonly takenAtMs: number;
    }
  | { readonly kind: 'broken'; readonly reason: string };

// Where a set goes, and what makes and opens a copy of the store.
export interface BackupSource {
  // How often a set is staged.
  readonly everyMs: number;
  readonly staging: BackupStaging;

  // Copies the store into a folder that doesn't exist yet.
  readonly copyStore: (folder: string) => Promise<CopyMark>;

  // Whether files that nixie keeps are gone from their folder.
  readonly probeLacksFiles: () => Promise<boolean>;

  // The line of history the store is on, or null before its first copy.
  readonly readLineID: () => Promise<string | null>;

  // Opens a pair that came back from storage.
  readonly openCopy: (folder: string) => Promise<OpenedCopy>;
}

export interface BackupsOptions {
  // Null turns every backup off, also after a forget.
  readonly source: BackupSource | null;

  // The host's own clock, which tells how late a backup is.
  readonly clock: Clock;

  // The files saved before a time and still kept, or null when the files live in the store.
  readonly listKeptFiles: WiredReadPort<
    [asked: { readonly savedBeforeMs: number }],
    readonly string[]
  > | null;
}

// What a client shows as waiting for the user, in the shape that notifications read.
export interface WaitingItem {
  readonly subject: SubjectRef;
  readonly sinceMs: number;
  readonly level: 'alert';
}

export interface WaitingRead {
  readonly items: readonly WaitingItem[];

  // When the answer changes with no event, or null when it doesn't.
  readonly nextAtMs: number | null;
}

export interface NoticeOptions {
  readonly everyMs: number;
  readonly startedAtMs: number;
}

export interface Notice {
  readonly cause: 'failed' | 'late' | 'check';
  readonly sinceMs: number;

  // The oldest set in trouble, so the user hears of one outage once. Null when none was staged.
  readonly setID: string | null;
}

export interface PickedNotice {
  readonly notice: Notice | null;

  // When the answer changes with no event, or null when it doesn't.
  readonly nextAtMs: number | null;
}

// State.

// asked: the user asked for a set, and no copy is made yet.
type SetState = 'asked' | 'staged' | 'published' | 'failed' | 'withdrawn';

export type CheckOutcome = 'opens' | 'broken' | 'no-answer';

interface BackupSetsTable {
  set_id: string;
  state: SetState;

  // Null until the set is staged.
  set_number: number | null;
  log_seq: number | null;
  staged_at_ms: number | null;

  // Null until the job's receipt is recorded.
  received_at_ms: number | null;
  received_event_id: string | null;

  // The last check of the newest pair in storage while this was the newest published set.
  check_outcome: CheckOutcome | null;
  checked_at_ms: number | null;
  checked_seq: number | null;
}

export interface BackupsTables {
  backups_sets: BackupSetsTable;
}

export interface BackupsScope {
  readonly name: 'backups';
  readonly tables: BackupsTables;
  readonly subjects: 'backups.set';
}

// A set that has a number, which each one but an ask has.
export interface NumberedSet {
  readonly setID: string;
  readonly state: Exclude<SetState, 'asked'>;
  readonly set: number;
  readonly logSeq: number;
  readonly stagedAtMs: number;
  readonly receivedAtMs: number | null;
  readonly receivedEventID: string | null;
}

export interface LastCheck {
  readonly setID: string;
  readonly outcome: CheckOutcome;
  readonly atMs: number;
}

// Events. Every event's subject is the set it tells of, by a random ID.

export type BackupEvent =
  | { readonly kind: 'backups.asked' }
  | {
      readonly kind: 'backups.staged';
      readonly payload: {
        readonly set: number;
        readonly logSeq: number;
        readonly why: Manifest['why'];
      };
    }
  | {
      readonly kind: 'backups.received';
      readonly payload: {
        readonly set: number;
        readonly outcome: 'published' | 'failed';
        readonly failure: string | null;
      };
    }
  | { readonly kind: 'backups.withdrawn'; readonly payload: { readonly set: number } }
  | {
      readonly kind: 'backups.checked';
      readonly payload: { readonly outcome: CheckOutcome; readonly reason: string | null };
    };
