import type { ReadTx } from '@heynixie/kernel';
import { collectPrivateRecords } from '../operations/collect-private-records.ts';
import { dropErasedTranscript } from '../state/drop-erased-transcript.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopScope } from '../types.ts';
import { collectCalls } from './collect-calls.ts';
import { collectThreadResults } from './collect-thread-results.ts';
import type { ThreadResult } from './collect-thread-results.ts';

export interface ThreadResults {
  // Newest first.
  readonly results: readonly ThreadResult[];

  // The events whose words stay out of the answer, because they are private or came after one that is.
  readonly hidden: ReadonlySet<string>;
}

// Every result of the thread's tools, with no words opened.
export async function readThreadResults(
  tx: ReadTx<LoopScope>,
  threadID: string,
): Promise<ThreadResults> {
  const stored = await readThreadRecords(tx, threadID);

  const records = dropErasedTranscript(stored);

  return {
    results: collectThreadResults(collectCalls(records)),
    hidden: collectPrivateRecords(records),
  };
}
