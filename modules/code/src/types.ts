import type { StagedFile } from '@heynixie/files';
import type { Clock } from '@heynixie/kernel';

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
export type CodeStep = 'copy-in' | 'set-up' | 'run' | 'copy-out' | 'close';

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

export interface CodeOptions {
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
}

// Each sending of a file to the user. A forget of what was sent takes the row.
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

export interface WrittenFile {
  readonly path: string;
  readonly mediaType: string;
  readonly content: Uint8Array<ArrayBuffer>;

  // The whole of a stream that the result shows cut, which nixie keeps and no list of files shows.
  readonly isStream?: true;
}

interface StagedOutput extends StagedFile {
  readonly isStream: boolean;
}

interface RunEnding {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly limit: string | null;
}

// What a finished program left, before its files are staged.
export type FinishedRun =
  | { readonly kind: 'refused'; readonly message: string }
  | (RunEnding & { readonly kind: 'ran'; readonly written: readonly WrittenFile[] });

export type PreparedRun =
  | { readonly kind: 'refused'; readonly message: string }
  | (RunEnding & { readonly kind: 'ran'; readonly staged: readonly StagedOutput[] });
