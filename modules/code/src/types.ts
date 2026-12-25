import type { StagedFile } from '@heynixie/files';
import type { ActionOrigin, Clock, SubjectRef, WiredReadPort } from '@heynixie/kernel';

// What a code run calls on its open sandbox, which the sandboxes service's sandbox fits
// structurally.

interface CodeCommand {
  readonly argv: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly cwd?: string;
}

export interface CollectedOutput {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly totalBytes: number;
  readonly isCut: boolean;
}

export interface CodeExecResult {
  readonly code: number | null;
  readonly signal: string | null;
  readonly stdout: CollectedOutput;
  readonly stderr: CollectedOutput;
}

export interface CodeFile {
  readonly path: string;
  readonly content: Uint8Array<ArrayBuffer>;
}

// A count is the kills since the sandbox started, which never falls. Unsupported means the guest
// holds no count, and failed means the read did not answer.
export type MemoryKillRead =
  | { readonly kind: 'count'; readonly kills: number }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'failed' };

export interface CodeSandbox {
  readonly exec: (command: CodeCommand, signal?: AbortSignal) => Promise<CodeExecResult>;
  readonly copyIn: (files: readonly CodeFile[]) => Promise<void>;
  readonly copyOut: (paths: readonly string[]) => Promise<readonly CodeFile[]>;

  // never rejects
  readonly readMemoryKills: (signal?: AbortSignal) => Promise<MemoryKillRead>;
}

// What a code run does in its open sandbox, in order.
export type CodeStep = 'copy-in' | 'set-up' | 'run' | 'copy-out';

// A code run that broke after its sandbox opened. The run's caller reads only that nixie could not
// finish it. An error's message can quote the program, its output or a secret, so nothing here holds
// it.
export interface CodeFailure {
  readonly sandboxID: string;

  // the step that broke, or that was under way at the call's time limit
  readonly step: CodeStep;

  // The error's code, such as ECONNRESET, or its class name when it has none. CALL_TIME_LIMIT at the
  // call's own time limit.
  readonly code: string;
}

// A note or a page that a program reads as a file, in the words its own feature keeps.
export interface CodeText {
  readonly subject: SubjectRef;
  readonly text: string;

  // Whether only the assistant may read it, which makes the result of the code run private too.
  readonly isPrivate: boolean;
}

// Null when it is unknown, forgotten, damaged or not the action's to read, which the feature that
// owns it decides.
type ReadCodeText = WiredReadPort<
  [action: ActionOrigin, id: string],
  CodeText | 'not-allowed' | null
>;

export interface CodeSkill {
  // Null for a skill that a feature brings, which has no record to forget.
  readonly subject: SubjectRef | null;

  // Each file by its path inside the skill's folder, SKILL.md too.
  readonly files: ReadonlyMap<string, string>;
}

export interface CodeTextPort {
  // The type whose short IDs the input takes, such as notebook.note.
  readonly subjectType: `${string}.${string}`;
  readonly read: ReadCodeText;
}

// Null for a name that is not on the action's skill list.
type ReadCodeSkill = WiredReadPort<[action: ActionOrigin, name: string], CodeSkill | null>;

// The inputs that other features own. One left out is no input of code.run, and nothing the
// assistant reads names it.
export interface CodeInputPorts {
  readonly notes?: CodeTextPort;
  readonly pages?: CodeTextPort;
  readonly readSkill?: ReadCodeSkill;
}

export interface CodeOptions extends CodeInputPorts {
  // The code image's name in the sandbox runtime. Null when the distribution has no code image:
  // the feature then uses no sandboxes, and every run refuses and says why.
  readonly image: string | null;
  readonly clock: Clock;

  // the thread that shows the user a sent file, such as the conversation's
  readonly threadID: string;

  // Gets each code run that broke partway, for the operator. A sandbox that could not start is the
  // sandboxes service's to report.
  readonly onFailure: (failure: CodeFailure) => void;
}

// State. The tables hold IDs only: the program's output stays in a sealed event, and each file it
// wrote in the files service.

interface CodeRunsTable {
  run_id: string;
  event_id: string;
}

// Each file a run wrote, so forgetting the run counts them, and a send names the run it came from.
interface CodeOutputsTable {
  file_id: string;
  run_id: string;
  event_id: string;

  // 1 for a stream that nixie kept whole, which is no file the program wrote
  is_stream: number;

  // 1 when the code run was given a file, or when nothing says
  had_files: number;
}

// Each time the user was sent a file, until a forget takes it.
interface CodeSendsTable {
  event_id: string;
  file_id: string;
}

export interface CodeTables {
  code_runs: CodeRunsTable;
  code_outputs: CodeOutputsTable;
  code_sends: CodeSendsTable;
}

export interface CodeScope {
  readonly name: 'code';
  readonly tables: CodeTables;
  readonly subjects: 'code.run' | 'code.send';
}

export type CodeLanguage = 'python' | 'javascript' | 'typescript' | 'bash';

export type StreamName = 'stdout' | 'stderr';

export interface WrittenFile {
  // relative to the work folder, such as out/totals.png
  readonly path: string;
  readonly mediaType: string;
  readonly content: Uint8Array<ArrayBuffer>;

  // The stream that the file keeps whole, or null for a file that the program wrote. No list of
  // files shows a kept stream.
  readonly stream: StreamName | null;
}

export interface StagedOutput
  extends StagedFile, Pick<WrittenFile, 'path' | 'mediaType' | 'stream'> {}

// What a result shows of one stream.
export interface StreamEnding {
  readonly text: string;

  // all that the program wrote to it, more than nixie kept when isCut
  readonly bytes: number;
  readonly isCut: boolean;
}

type CodeRunLimitKind = 'wall_time' | 'memory' | 'killed' | 'output' | 'files';

export interface CodeRunLimitHit {
  readonly kind: CodeRunLimitKind;
  readonly sentence: string;
}

interface RunEnding {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly stdout: StreamEnding;
  readonly stderr: StreamEnding;
  readonly limit: CodeRunLimitHit | null;

  // the files under out/ whose names no text can hold
  readonly filesLeftOut: number;

  // from the program's start to its end, to a tenth
  readonly seconds: number;
}

interface RunRefused {
  readonly kind: 'refused';
  readonly message: string;
}

// What a finished program left, before its files are staged.
export type FinishedRun =
  | RunRefused
  | (RunEnding & { readonly kind: 'ran'; readonly written: readonly WrittenFile[] });

export type PreparedRun =
  | RunRefused
  | (RunEnding & {
      readonly kind: 'ran';
      readonly staged: readonly StagedOutput[];

      // each file, note, page and skill that the program read, once
      readonly inputs: readonly SubjectRef[];
      readonly isPrivate: boolean;
    });
