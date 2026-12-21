import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { THREADS_SERVICE } from '../constants.ts';
import { writeDelivery } from '../messages/write-delivery.ts';
import type { DeliveryFacts } from '../messages/write-delivery.ts';
import { writeThreadFinished } from '../thread/write-thread-finished.ts';
import type { Finishing } from '../thread/write-thread-finished.ts';
import type { ThreadsScope } from '../types.ts';

// Ends the run as a finish does, and wakes a thread left open with runStopped, so its runner ends
// what it started outside. It returns the run, which the caller stops in the same transaction.
export async function writeRunStopped(
  tx: WriteTx<ThreadsScope>,
  facts: DeliveryFacts,
  finishing: Finishing,
): Promise<SubjectRef | null> {
  const run = await writeThreadFinished(tx, facts, finishing);

  if (run === null || finishing.leave !== 'open') {
    return run;
  }

  await writeDelivery(tx, facts, {
    threadID: finishing.threadID,
    sender: THREADS_SERVICE,
    type: 'threads.runStopped',
    delivery: {
      key: `run-stopped:${run.type}:${run.id}`,
      value: { run: { type: run.type, id: run.id } },
      copies: [],
      wake: true,
    },
  });

  return run;
}
