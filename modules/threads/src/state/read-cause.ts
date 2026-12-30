import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { ThreadsScope } from '../types.ts';
import { collectThreadSubjects } from './collect-thread-subjects.ts';
import { readThreadRow } from './read-thread-row.ts';

export async function readCause(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
): Promise<readonly SubjectRef[]> {
  const thread = await readThreadRow(tx, threadID);

  return thread === null ? [] : collectThreadSubjects(thread);
}
