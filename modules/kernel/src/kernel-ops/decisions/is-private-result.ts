import type { ActionResult } from '../../types.ts';

export function isPrivateResult(result: ActionResult): boolean {
  return 'isPrivate' in result && result.isPrivate === true;
}
