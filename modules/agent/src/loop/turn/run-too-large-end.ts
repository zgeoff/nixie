import type { Oversize } from './find-oversize.ts';
import type { Moved, StepRun } from './types.ts';
import { writeTurnEnd } from './write-turn-end.ts';

// The same records would give the same request, so the turn fails and nothing tries it again.
export async function runTooLargeEnd(
  run: StepRun,
  turnID: string,
  request: Oversize,
): Promise<Moved> {
  await writeTurnEnd(run, turnID, {
    outcome: 'failed',
    reason: {
      kind: 'request-too-large',
      bytes: request.bytes,
      limitBytes: request.limitBytes,
    },
  });

  return 'continue';
}
