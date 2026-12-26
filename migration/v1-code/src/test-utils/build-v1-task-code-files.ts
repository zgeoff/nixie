import { buildV1Record } from '@heynixie/v1-import/test-utils';
import type { V1SealedRecord } from '@heynixie/v1-import/test-utils';

export interface V1TaskCodeFile {
  readonly fileID: string;
  readonly path: string;
  readonly text: string;
  readonly mediaType: string;
}

export interface V1TaskCodeFilesInput {
  readonly taskID: string;

  // the sequence of the v1 tool result that wrote the files
  readonly sequence: number;
  readonly files: readonly V1TaskCodeFile[];
}

export interface V1TaskCodeFiles {
  // the tool result on the task's thread, to seal under a kept key with the content below
  readonly record: V1SealedRecord['record'];
  readonly content: string;

  // each file's bytes, as the attachment at its position on the record
  readonly attachments: readonly Uint8Array[];

  // v1's two code tables, created only when missing, then one code_files row per file
  readonly sql: readonly string[];
}

// The v1 rows and sealed parts of one task's code run, for a v1 source fixture to write. The task's
// own tasks row is the fixture's to write.
export function buildV1TaskCodeFiles(input: V1TaskCodeFilesInput): V1TaskCodeFiles {
  return {
    record: buildV1Record({ sequence: input.sequence, kind: 'tool_result', thread: input.taskID }),
    content: JSON.stringify({
      result: {
        files: input.files.map((file) => ({
          file: file.fileID,
          path: file.path,
          bytes: new TextEncoder().encode(file.text).byteLength,
        })),
      },
    }),
    attachments: input.files.map((file) => new TextEncoder().encode(file.text)),
    sql: [
      'create table if not exists code_files (file_id text primary key, thread text not null, sequence integer not null, position integer not null, bytes integer not null, media_type text not null)',
      'create table if not exists code_file_sends (sequence integer primary key, file_id text not null, thread text not null)',
      ...input.files.map(
        (file, position) =>
          `insert into code_files values ('${file.fileID}', '${input.taskID}', ${String(input.sequence)}, ${String(position)}, ${String(new TextEncoder().encode(file.text).byteLength)}, '${file.mediaType}')`,
      ),
    ],
  };
}
