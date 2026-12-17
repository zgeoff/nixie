import type { ReadTx } from '@heynixie/kernel';
import { WORK_DIRECTORY } from '../constants.ts';
import type { CodeFile, CodeScope, UsedInput } from '../types.ts';
import { describeUnreadable } from './describe-unreadable.ts';

export interface CodeRunFileInput {
  readonly path: string;
  readonly file: string;
}

export type InputFiles =
  | {
      readonly kind: 'read';
      readonly files: readonly CodeFile[];
      readonly inputs: readonly UsedInput[];
    }
  | { readonly kind: 'refused'; readonly message: string };

// Each input is a file an earlier run wrote for the same caller, at its path in the work folder.
export async function readInputFiles(
  tx: ReadTx<CodeScope>,
  scope: string,
  entries: readonly CodeRunFileInput[],
): Promise<InputFiles> {
  const files: CodeFile[] = [];
  const inputs: UsedInput[] = [];

  for (const entry of entries) {
    const row = await tx.db
      .selectFrom('code_files')
      .select('event_id')
      .where('file_id', '=', entry.file)
      .where('scope', '=', scope)
      .executeTakeFirst();

    if (row === undefined) {
      return {
        kind: 'refused',
        message: `No file ${entry.file} belongs to this conversation or task.`,
      };
    }

    const opened = await tx.readAttachment(row.event_id, entry.file);

    if (opened.kind !== 'present') {
      return { kind: 'refused', message: describeUnreadable(entry.file, opened.kind) };
    }

    files.push({ path: `${WORK_DIRECTORY}/${entry.path}`, content: Uint8Array.from(opened.bytes) });
    inputs.push({ file: entry.file, eventID: row.event_id });
  }

  return { kind: 'read', files, inputs };
}
