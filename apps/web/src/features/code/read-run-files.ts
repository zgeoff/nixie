import type { OutputOf } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// The files that a code run wrote, up to 100 of them, or null when they did not load.
export async function readRunFiles(
  run: SubjectRef,
  read: ReadAct,
): Promise<OutputOf<'files.list'> | null> {
  const listed = await toSettledResult(read('files.list', { madeWith: run, limit: 100 }));

  return listed.status === 'fulfilled' ? listed.value : null;
}
