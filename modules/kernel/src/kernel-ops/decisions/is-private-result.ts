import type { ActionResult } from '../../types.ts';

// A refusal or a failure carries no private mark of its own, so one from an action whose words are
// private counts as private too.
export function isPrivateResult(result: ActionResult, isSummaryPrivate: boolean): boolean {
  if ('isPrivate' in result && result.isPrivate) {
    return true;
  }

  return isSummaryPrivate && (result.kind === 'refused' || result.kind === 'failed');
}
