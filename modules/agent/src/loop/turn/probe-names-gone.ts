import type { ReadTx } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';
import type { LoopScope } from '../types.ts';
import { probeFilesGone } from './probe-files-gone.ts';
import type { StepRun } from './types.ts';

// Whether a file that a message names was forgotten since the message was read, so its words must be
// read again. Ask in the transaction that keeps the words, since a forget erases only copies already
// kept.
export function probeNamesGone(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  messages: readonly ThreadMessage[],
): Promise<boolean> {
  const named = messages.flatMap((message) => message.namedFiles ?? []);

  return probeFilesGone(
    tx,
    run,
    named.map((file) => file.id),
  );
}
