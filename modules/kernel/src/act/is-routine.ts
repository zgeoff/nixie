import type { Judgement } from './judge-action.ts';
import type { ActRequest } from './types.ts';

// A routine read is the user's own look, which changes nothing and needs no question. A journalled
// action is never routine, because its replay needs the whole result.
export function isRoutine(
  request: Pick<ActRequest, 'inspection' | 'journal'>,
  judged: Judgement,
): boolean {
  return (
    request.inspection &&
    request.journal === null &&
    judged.kind === 'ruled' &&
    judged.ruling.kind === 'allow' &&
    !judged.impact.changesData
  );
}
