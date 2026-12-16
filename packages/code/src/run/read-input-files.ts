import type { ReadTx } from '@heynixie/core';
import type { FileSpec } from '@heynixie/sandbox';
import { WORK_DIRECTORY } from '../constants.ts';
import type { CodeRunFileInput, UsedInput } from '../types.ts';
import { describeUnreadable } from './describe-unreadable.ts';

export type InputFiles =
  | {
      readonly kind: 'read';
      readonly files: readonly FileSpec[];
      readonly inputs: readonly UsedInput[];
    }
  | { readonly kind: 'refused'; readonly message: string };

// Each input is a file an earlier run wrote for the same caller, at its path in the work folder.
export function readInputFiles(
  tx: ReadTx,
  scope: string,
  entries: readonly CodeRunFileInput[],
): InputFiles {
  const files: FileSpec[] = [];
  const inputs: UsedInput[] = [];

  for (const entry of entries) {
    const row = tx.get(
      'SELECT event_id FROM code_files WHERE file_id = ? AND scope = ?',
      entry.file,
      scope,
    );

    const eventID = row?.['event_id'];

    if (typeof eventID !== 'string') {
      return {
        kind: 'refused',
        message: `No file ${entry.file} belongs to this conversation or task.`,
      };
    }

    const opened = tx.readAttachment(eventID, entry.file);

    if (opened.kind !== 'present') {
      return { kind: 'refused', message: describeUnreadable(entry.file, opened.kind) };
    }

    files.push({ path: `${WORK_DIRECTORY}/${entry.path}`, content: opened.bytes });
    inputs.push({ file: entry.file, eventID });
  }

  return { kind: 'read', files, inputs };
}
