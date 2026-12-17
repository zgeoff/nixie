import type { Deliver } from '@heynixie/agent';
import type { Clock } from '@heynixie/kernel';

// The sandbox port. Code declares only what it calls; the distribution passes a sandbox adapter,
// which fits it structurally.

interface CodeSandboxLimits {
  readonly vcpus: number;
  readonly memoryMiB: number;

  // the guest's writable disk, which holds every file it writes
  readonly diskMiB: number;
}

export interface CodeSandboxSpec {
  // the image's name in the sandbox runtime
  readonly image: string;

  // who the sandbox belongs to, so a restarted host can find and remove what it left
  readonly owner: string;
  readonly limits: CodeSandboxLimits;

  // a code run's sandbox has no way out at all
  readonly toolRoute: false;
}

export interface CodeCommand {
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

  // ends every process in the sandbox; safe to call twice
  readonly destroy: () => Promise<void>;
}

export interface CodeSandboxes {
  readonly create: (spec: CodeSandboxSpec) => Promise<CodeSandbox>;
}

export interface CodeOptions {
  // null when the distribution has no code image: every run then refuses and says why
  readonly sandboxes: CodeSandboxes | null;

  // the code image's name in the sandbox runtime
  readonly image: string;
  readonly clock: Clock;

  // the receiver of a sent file: the thread that homeThreadID names
  readonly deliver: Deliver;

  // the thread a sent file reaches, and the files of a caller whose cause names no thread
  readonly homeThreadID: string;
}

// State. The tables hold IDs, sizes and scopes only: the program's output, each file's path and its
// bytes stay in sealed events.

interface CodeRunsTable {
  run_id: string;
  event_id: string;
  scope: string;
}

interface CodeFilesTable {
  file_id: string;
  run_id: string;
  event_id: string;
  scope: string;
  bytes: number;
  media_type: string;
}

interface CodeSendsTable {
  event_id: string;
  file_id: string;
  scope: string;
}

export interface CodeTables {
  code_runs: CodeRunsTable;
  code_files: CodeFilesTable;
  code_sends: CodeSendsTable;
}

export interface CodeScope {
  readonly name: 'code';
  readonly tables: CodeTables;
  readonly subjects: 'code.run' | 'code.file';
}

export type CodeLanguage = 'python' | 'javascript' | 'typescript' | 'bash';

export interface UsedInput {
  readonly file: string;
  readonly eventID: string;
}

export interface WrittenFile {
  readonly path: string;
  readonly mediaType: string;
  readonly content: Uint8Array<ArrayBuffer>;
}

export type PreparedRun =
  | { readonly kind: 'refused'; readonly message: string }
  | {
      readonly kind: 'ran';
      readonly scope: string;
      readonly inputs: readonly UsedInput[];
      readonly exitCode: number | null;
      readonly signal: string | null;
      readonly stdout: string;
      readonly stderr: string;
      readonly limit: string | null;
      readonly written: readonly WrittenFile[];
    };
