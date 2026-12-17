import type { ReadTransaction } from '@heynixie/storage';
import type { SubjectRef } from '../types.ts';
import { readSubjectState } from './read-subject-state.ts';

// True when the subject has events of its owner and none of them is present.
export async function readIsErased(tx: ReadTransaction, subject: SubjectRef): Promise<boolean> {
  const state = await readSubjectState(tx, subject);

  return state === 'erased';
}
