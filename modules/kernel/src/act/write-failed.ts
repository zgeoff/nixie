import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { isPrivateEnd } from './is-private-end.ts';
import type { HiddenReason } from './private-reason-error.ts';
import { readActionPrivacy } from './read-action-privacy.ts';
import type { ActDeps } from './types.ts';
import { writeSettledAs } from './write-settled.ts';
import type { SettledResult } from './write-settled.ts';

export interface FailedAction {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;

  // The input the action ran with, parsed.
  readonly value: unknown;

  // Whether somebody but the actor who asked hears how the action ended, such as in the reply to its
  // approval.
  readonly isShared: boolean;
  readonly reason: string;

  // The whole reason, when the reason leaves private words out.
  readonly hidden?: HiddenReason;
  readonly reads: readonly SubjectRef[];
}

// Settles an action that its own code failed. The error can quote a private line of a card that
// nixie never drew, so the card is drawn here to say whether the reason is private.
export async function writeFailed(
  deps: ActDeps,
  ktx: KernelWriteTx,
  failed: FailedAction,
): Promise<SettledResult> {
  const actionID = failed.actionID;
  const result: SettledResult = { kind: 'failed', actionID, reason: failed.reason };

  const privacy = await readActionPrivacy(deps, ktx, {
    actionID,
    installed: failed.installed,
    values: [failed.value],
    isShared: failed.isShared,
  });

  const isPrivate = failed.hidden !== undefined || isPrivateEnd(result, privacy);

  return writeSettledAs(ktx, {
    actionID,
    result: isPrivate ? { ...result, isPrivate: true } : result,
    reads: failed.reads,
    stored: { kind: 'whole' },
    ...(failed.hidden === undefined
      ? {}
      : {
          opened: { ...result, reason: failed.hidden.text, isPrivate: true },
          sources: failed.hidden.sources,
        }),
  });
}
