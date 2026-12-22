import type { ActionResult } from '../../types.ts';

// A result that is lost or was never kept reads as failed with no private mark, so one from an action
// whose words are private counts as private too.
export function isPrivateResult(result: ActionResult, isSummaryPrivate: boolean): boolean {
  if ('isPrivate' in result && result.isPrivate) {
    return true;
  }

  return isSummaryPrivate && (result.kind === 'refused' || result.kind === 'failed');
}
