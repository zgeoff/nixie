import type { CodeImportPlan } from '@heynixie/code/import';
import type { SubjectRef } from '@heynixie/events';
import type { TableAccount } from '@heynixie/v1-import/extension';
import type { V1StreamName } from './find-stream-name.ts';

// One v1 code_files row: a file a v1 tool run wrote, held as the attachment at `position` of the
// tool result record at `sequence`.
export interface V1CodeFile {
  readonly fileID: string;
  readonly thread: string;
  readonly sequence: number;
  readonly position: number;
  readonly bytes: number;
  readonly mediaType: string;
}

// One v1 code_file_sends row: the record at `sequence` showed the file in `thread`.
export interface V1CodeSend {
  readonly sequence: number;
  readonly fileID: string;
  readonly thread: string;
}

export interface V1CodeRecord {
  readonly sequence: number;
  readonly recordedAtMs: number;
  readonly thread: string | null;

  // the record of the call, for a tool result
  readonly parent: number | null;
}

export interface V1CodeSource {
  readonly files: readonly V1CodeFile[];
  readonly sends: readonly V1CodeSend[];

  // the sequence of the tool result of each program that wrote no file, which no code table lists
  readonly resultsWithoutFiles: readonly number[];

  // the record behind each file, each send and each of those results, by sequence
  readonly records: ReadonlyMap<number, V1CodeRecord>;

  // the ID of each v1 task, whose thread v1 named by that ID
  readonly taskIDs: ReadonlySet<string>;
}

// What the staged history holds for one v1 file: its bytes and the path the tool result named;
// forgotten when the owner forgot the result in v1; discarded when v1 dropped its key as routine
// cleanup; lost when its key is gone with neither behind it.
export type StagedFile =
  | {
      readonly kind: 'present';
      readonly content: Uint8Array;
      readonly path: string | null;

      // the stream it keeps whole, which v1 never listed among the files
      readonly stream: V1StreamName | null;
    }
  | { readonly kind: GoneKind };

// What a v1 program had read: the v1 ID of each file, and each note that the import brought.
export interface StagedInputs {
  readonly fileIDs: readonly string[];
  readonly subjects: readonly SubjectRef[];
}

// Why the staged history holds a v1 record's content no more: the owner forgot it in v1, v1 dropped
// its key as routine cleanup, or its key is gone with neither behind it.
export type GoneKind = 'forgotten' | 'discarded' | 'lost';

// What the staged history holds of one v1 send's own record.
export type StagedRecord = 'present' | GoneKind;

// What the import does with one v1 file: copies it into a scope, with the scope of each send mark,
// or leaves it out for a reason.
export type FileOutcome =
  | { readonly kind: 'copied'; readonly scope: string; readonly sendScopes: readonly string[] }
  | { readonly kind: 'left-out'; readonly reason: string };

interface CodeImportCounts {
  readonly runs: number;
  readonly files: number;
  readonly sends: number;

  // the bytes copied out of history into the files service, each held twice from then on
  readonly bytesCopied: number;

  // files that a program wrote whose tool result named no path, which keep their v1 ID as their name
  readonly filesWithoutPath: number;

  // kept streams of a program whose call no record describes, so a forget of what it read leaves them
  readonly streamsWithoutInputs: number;

  // code runs that nixie can't link to what they read, so a forget of it leaves what they printed in
  // v1's own record. A code run is linked only through its kept stream.
  readonly runsWithoutInputs: number;
  readonly filesForgotten: number;
  readonly filesDiscarded: number;
  readonly filesLost: number;
  readonly filesOffThread: number;
  readonly sendsLeftOut: number;
}

export interface CodePlan {
  readonly plan: CodeImportPlan;
  readonly counts: CodeImportCounts;
  readonly accounted: Readonly<Record<string, TableAccount>>;

  // the files copied into each task's scope, by v1 task ID
  readonly filesByTask: ReadonlyMap<string, number>;

  // what becomes of each v1 file, by its v1 ID, for verify to hold the store to
  readonly outcomes: ReadonlyMap<string, FileOutcome>;
  readonly excluded: readonly {
    readonly table: string;
    readonly rows: number;
    readonly reason: string;
  }[];
}
