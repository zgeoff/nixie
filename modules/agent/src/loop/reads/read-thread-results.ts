import type { ReadTx } from '@heynixie/kernel';
import { dropErasedTranscript } from '../state/drop-erased-transcript.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopScope } from '../types.ts';
import { collectCalls } from './collect-calls.ts';
import { collectThreadResults } from './collect-thread-results.ts';
import type { ThreadResult } from './collect-thread-results.ts';

// Every result of the thread's tools, newest first, with no words opened.
export async function readThreadResults(
  tx: ReadTx<LoopScope>,
  threadID: string,
): Promise<readonly ThreadResult[]> {
  const stored = await readThreadRecords(tx, threadID);

  return collectThreadResults(collectCalls(dropErasedTranscript(stored)));
}
