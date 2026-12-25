import type { OutputOf } from '@heynixie/contract';

type ReadAction = OutputOf<'kernel.result'>;

// What you opened of an action, or null when you opened it before the action ended and it has ended
// since. Those words say that it hasn't finished, and only another press may open the ones it ended
// with.
export function pickCurrentOpening(opened: ReadAction | null, read: ReadAction): ReadAction | null {
  return opened !== null && !hasEnded(opened) && hasEnded(read) ? null : opened;
}

function hasEnded(action: ReadAction): boolean {
  return (
    action.result !== null && action.result.kind !== 'asked' && action.result.kind !== 'sending'
  );
}
