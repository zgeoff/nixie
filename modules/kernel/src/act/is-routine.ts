import type { Judgement } from './judge-action.ts';
import type { ActRequest } from './types.ts';

// A routine read is the user's own look, which changes nothing but the record of the look and
// needs no question. An action under a key is never routine, because a repeat of the key needs the
// whole result.
export function isRoutine(
  request: Pick<ActRequest, 'inspection' | 'once'>,
  judged: Judgement,
  isLook: boolean,
): boolean {
  return (
    request.inspection &&
    request.once === null &&
    judged.kind === 'ruled' &&
    judged.ruling.kind === 'allow' &&
    (isLook || !judged.impact.changesData)
  );
}
