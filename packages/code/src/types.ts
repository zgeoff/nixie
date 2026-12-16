import type { Clock, Feature, Operation, Ref, WriteTx } from '@heynixie/core';
import type { SandboxAdapter } from '@heynixie/sandbox';

export type CodeLanguage = 'python' | 'javascript' | 'typescript' | 'bash';

export interface CodeRunFileInput {
  // where the file lands, relative to the work folder, such as data/orders.csv
  readonly path: string;

  // a file an earlier code run wrote for the same caller
  readonly file: string;
}

export interface CodeRunInput {
  readonly language: CodeLanguage;
  readonly program: string;

  // none when left out
  readonly files?: readonly CodeRunFileInput[];
}

export interface CodeFileView {
  readonly file: string;
  readonly path: string;
  readonly bytes: number;
  readonly mediaType: string;
}

export type CodeRunOutput =
  | {
      readonly kind: 'ran';
      readonly run: string;
      readonly exitCode: number | null;
      readonly signal: string | null;
      readonly stdout: string;
      readonly stderr: string;

      // the first limit the program reached, as a sentence, or null
      readonly limit: string | null;
      readonly files: readonly CodeFileView[];
    }
  | { readonly kind: 'refused'; readonly message: string };

export interface CodeFileInput {
  readonly file: string;
}

export type ReadFileOutput =
  | {
      readonly kind: 'file';
      readonly name: string;
      readonly mediaType: string;

      // the file's bytes, base64
      readonly content: string;
    }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'damaged'; readonly message: string };

export interface SendFileInput {
  readonly file: string;
  readonly caption?: string;
}

// The fields of v1's file-send result, which a client shows under a reply.
export interface SentFile {
  readonly file: string;
  readonly name: string;
  readonly bytes: number;
  readonly mediaType: string;
}

export type SendFileOutput =
  | ({ readonly kind: 'sent'; readonly run: string } & SentFile)
  | { readonly kind: 'not-found' }
  | { readonly kind: 'damaged'; readonly message: string };

export interface ForgetRunInput {
  readonly run: string;
}

export type ForgetRunOutput = { readonly kind: 'forgotten' } | { readonly kind: 'not-found' };

// The conversation's receiver, declared here in the shape this feature sends, so neither package
// imports the other.
export interface FileItem {
  readonly key: string;
  readonly text: string;
  readonly source: Ref;
  readonly file: SentFile;
}

export type FileReceived =
  | { readonly kind: 'accepted'; readonly receipt: string }
  | { readonly kind: 'wait'; readonly reason: string };

export type ReceiveFile = (tx: WriteTx, item: FileItem) => FileReceived;

export interface CodeOptions {
  readonly sandboxes: SandboxAdapter;

  // the code image's name in the sandbox runtime
  readonly image: string;
  readonly clock: Clock;
  readonly receiveFile: ReceiveFile;
}

export interface CodeOperations {
  readonly 'code.run': Operation<CodeRunInput, CodeRunOutput, PreparedRun>;
  readonly 'code.read-file': Operation<CodeFileInput, ReadFileOutput, string>;
  readonly 'code.send-file': Operation<SendFileInput, SendFileOutput, string>;
  readonly 'code.forget': Operation<ForgetRunInput, ForgetRunOutput>;
}

export type Code = Feature<CodeOperations>;

export interface UsedInput {
  readonly file: string;
  readonly eventID: string;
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

export interface WrittenFile {
  readonly path: string;
  readonly mediaType: string;
  readonly content: Uint8Array<ArrayBuffer>;
}
