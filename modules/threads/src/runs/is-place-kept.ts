import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';

interface EndedAction {
  readonly kind: ActionResult['kind'];

  // The earlier question whose no stands for this action too.
  readonly earlierShortID?: string;

  // How its send ended.
  readonly outcome?: Extract<ActionResult, { readonly kind: 'sent' }>['outcome'];
}

// Whether an action keeps its place in its run's limits once the step has its result. One that came to
// nothing at once gives it back, and so does one the user had said no to before.
export function isPlaceKept(ended: EndedAction): boolean {
  return match(ended.kind)
    .returnType<boolean>()
    .with('invalid', 'unreachable', 'denied', 'refused', 'failed', () => false)
    .with('rejected', () => ended.earlierShortID === undefined)
    .with('sent', () => ended.outcome?.kind !== 'failed' || ended.outcome.mayHaveGone === true)
    .with(
      'done',
      'asked',
      'sending',
      'withdrawn',
      'expired',
      'revoked',
      'stopped',
      'diverged',
      () => true,
    )
    .exhaustive();
}
