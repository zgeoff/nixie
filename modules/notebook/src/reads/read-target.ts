import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import type { NotebookOptions, NotebookScope } from '../types.ts';

export interface TargetWords {
  readonly title: string | null;
  readonly isGone: boolean;
}

// Another feature's record at the end of a link, in the app's words.
export async function readTarget(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'describeRecord'>,
  action: ActionOrigin | null,
  subject: SubjectRef,
): Promise<TargetWords> {
  if ((await tx.readSubjectState(subject)) !== 'present') {
    return { title: null, isGone: true };
  }

  return { title: await options.describeRecord(tx.wired, action, subject), isGone: false };
}
