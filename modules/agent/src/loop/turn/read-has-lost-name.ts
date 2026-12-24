import type { ReadTx } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';
import type { LoopScope } from '../types.ts';
import { collectNamedSubjects } from './collect-named-subjects.ts';
import { readHasForgotten } from './read-has-forgotten.ts';
import type { StepRun } from './types.ts';

// Whether something that one of the messages names, such as a file, was forgotten since the step read its records, so the
// messages must be read again. Ask in the transaction that keeps the words, since a forget erases only
// copies already kept.
export function readHasLostName(
  tx: ReadTx<LoopScope>,
  run: Pick<StepRun, 'forgetSeq'>,
  messages: readonly ThreadMessage[],
): Promise<boolean> {
  return readHasForgotten(tx, collectNamedSubjects(messages), run.forgetSeq);
}
