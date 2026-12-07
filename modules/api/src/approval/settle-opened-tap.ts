import { toErrorFields } from '@heynixie/logger';
import type { OpenedTap } from '../passkey/create-passkey-answer-gate';
import type { APIContext } from '../types';

// Lets the feature that opened a tap finish what it left for after the answer's commit. The answer
// has committed, so a failure here is logged and the answer stands.
export async function settleOpenedTap(
  context: Pick<APIContext, 'logger'>,
  opened: OpenedTap | null,
): Promise<void> {
  if (opened === null || opened.check.settle === undefined) {
    return;
  }

  try {
    await opened.check.settle(opened.actionID);
  } catch (error) {
    context.logger?.(
      'approval.tap_settle_failed',
      { actionID: opened.actionID, ...toErrorFields(error) },
      'error',
    );
  }
}
