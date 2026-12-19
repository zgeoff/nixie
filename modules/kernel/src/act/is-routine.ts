import type { Judgement } from './judge-action.ts';
import type { ActRequest } from './types.ts';

// A routine read is the user's own look, which changes nothing and needs no question. An action under a
// key is never routine, because a repeat of the key needs the whole result.
export function isRoutine(
  request: Pick<ActRequest, 'inspection' | 'once'>,
  judged: Judgement,
): boolean {
  return (
    request.inspection &&
    request.once === null &&
    judged.kind === 'ruled' &&
    judged.ruling.kind === 'allow' &&
    !judged.impact.changesData
  );
}
