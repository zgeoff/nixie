import { toSettledResult } from '@zgeoff/std';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';
import { formatRecoveryCode } from './format-recovery-code.ts';
import { LockStepError } from './lock-step-error.ts';
import type { ConfirmedCode, KeyBytes } from './types.ts';

interface MadeCode {
  readonly code: KeyBytes;
  readonly recoveryCopy: string;
}

const UNCONFIRMED =
  'nixie did not confirm the recovery code, so this page can’t show it. Make a new one.';

// The new recovery code as text, once the change ended and nixie was found to hold the very copy
// that the code opens. Any other code would open nothing on the day you need it.
export async function readConfirmedCode(
  nixie: NixieClient,
  change: Promise<unknown>,
  made: MadeCode,
): Promise<ConfirmedCode> {
  const changed = await toSettledResult(change);
  const view = await toSettledResult(runRead(nixie, 'vault.read-lock', {}));

  const held = view.status === 'fulfilled' ? view.value.lock : null;

  // Also when the answer was lost: nixie holds this copy, so no older code opens anything.
  if (held?.recoveryCopy === made.recoveryCopy) {
    return { text: formatRecoveryCode(made.code), view: held };
  }

  // a refusal stored nothing, and says why itself
  if (changed.status === 'rejected' && !(changed.reason instanceof NoAnswerError)) {
    throw changed.reason;
  }

  throw new LockStepError(UNCONFIRMED);
}
