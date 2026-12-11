import { removeTranscriptKeys } from '@heynixie/models';
import { pickUnsentOpening } from './pick-unsent-opening';
import type { LoopStep } from './types';

// A kill between an opening's commit and the removal of the keys before it leaves those keys
// readable. No request has gone since such an opening, so the step removes them again, whether or
// not it sends a request.
export async function removeKeysBeforeUnsentOpening(loop: LoopStep): Promise<void> {
  const opening = pickUnsentOpening(loop.records);

  if (opening !== null) {
    await removeTranscriptKeys(loop.step.run.context.log, loop.step.input.taskID, opening);
  }
}
