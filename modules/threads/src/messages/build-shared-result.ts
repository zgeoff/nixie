import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';

// The result as the message keeps it, without what a private one returned.
export function buildSharedResult(result: ActionResult): ActionResult {
  return match(result)
    .returnType<ActionResult>()
    .with({ kind: 'done', isPrivate: true }, (done) => ({ ...done, value: null }))
    .with({ kind: 'sent', isPrivate: true, outcome: { kind: 'done' } }, (sent) => ({
      ...sent,
      outcome: { ...sent.outcome, sent: null },
    }))
    .otherwise(() => result);
}
