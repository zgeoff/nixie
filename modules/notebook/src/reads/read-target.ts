import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import type { NotebookOptions, NotebookScope } from '../types.ts';

export interface TargetWords {
  readonly title: string | null;
  readonly isGone: boolean;
  readonly isHidden?: true;
}

// Another feature's record at the end of a link, in the app's words.
export async function readTarget(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'describeRecord' | 'readIsHidden'>,
  action: ActionOrigin | null,
  subject: SubjectRef,
): Promise<TargetWords> {
  // reach comes first, so a record out of reach stays hidden once it is forgotten
  const isHidden =
    action === null ? false : await options.readIsHidden?.(tx.wired, action.actor, subject);

  if (isHidden === true) {
    return { title: null, isGone: false, isHidden: true };
  }

  if ((await tx.readSubjectState(subject)) !== 'present') {
    return { title: null, isGone: true };
  }

  return { title: await options.describeRecord(tx.wired, action, subject), isGone: false };
}
