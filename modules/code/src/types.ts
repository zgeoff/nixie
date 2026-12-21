import type { StagedFile } from '@heynixie/files';
import type { ActionOrigin, Clock, SubjectRef, WiredPort } from '@heynixie/kernel';

// What a code run calls on its open sandbox, which the sandboxes service's sandbox fits
// structurally.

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
}

export interface CodeOptions {
  // The code image's name in the sandbox runtime. Null when the distribution has no code image:
  // the feature then uses no sandboxes, and every run refuses and says why.
  readonly image: string | null;
  readonly clock: Clock;

  // the receiver of a sent file, such as the conversation
  readonly deliver: DeliverFile;
}

// A message that holds one file, handed to the receiver in the sender's transaction.
export interface FileMessage {
  // Stable per message: a repeat of the key delivers nothing new.
  readonly key: string;

  // May be blank.
  readonly text: string;

  // The record the message copies, so forgetting it erases the message too.
  readonly source: SubjectRef;
  readonly files: readonly string[];

  // The action that hands the files on, which must be able to open each one.
  readonly giver: ActionOrigin;
}

type FileDelivered =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string };

export type DeliverFile = WiredPort<[message: FileMessage], FileDelivered>;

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

export interface CodeTables {
  code_runs: CodeRunsTable;
  code_outputs: CodeOutputsTable;
}

export interface CodeScope {
  readonly name: 'code';
  readonly tables: CodeTables;
  readonly subjects: 'code.run';
}

export type CodeLanguage = 'python' | 'javascript' | 'typescript' | 'bash';

export interface WrittenFile {
  readonly path: string;
  readonly mediaType: string;
  readonly content: Uint8Array<ArrayBuffer>;
}

interface RunEnding {
  // the files the program read, each checked again before anything is kept
  readonly inputs: readonly string[];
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
  | (RunEnding & { readonly kind: 'ran'; readonly staged: readonly StagedFile[] });
