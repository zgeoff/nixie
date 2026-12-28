import type { ReadTransaction } from '@heynixie/storage';
import type { SubjectRef } from '../types.ts';
import { readSubjectState } from './read-subject-state.ts';

export async function readIsErased(tx: ReadTransaction, subject: SubjectRef): Promise<boolean> {
  const state = await readSubjectState(tx, subject);

  return state === 'erased';
}
