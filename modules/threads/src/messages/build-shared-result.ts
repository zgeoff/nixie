import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';

const PRIVATE_REASON = 'The reason is private.';

// The result as the message keeps it, without what a private one returned or why it failed.
export function buildSharedResult(result: ActionResult): ActionResult {
  return match(result)
    .returnType<ActionResult>()
    .with({ kind: 'done', isPrivate: true }, (done) => ({ ...done, value: null }))
    .with({ kind: 'sent', isPrivate: true, outcome: { kind: 'done' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, sent: null },
    }))
    .with({ kind: 'sent', isPrivate: true, outcome: { kind: 'failed' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, reason: PRIVATE_REASON },
    }))
    .with({ kind: 'refused', isPrivate: true }, (refused) => ({
      kind: 'refused',
      actionID: refused.actionID,
      refusal: null,
      isPrivate: true,
      ...(refused.edits === undefined ? {} : { edits: refused.edits }),
    }))
    .with({ kind: 'failed', isPrivate: true }, (failed) => ({ ...failed, reason: PRIVATE_REASON }))
    .otherwise(() => result);
}
