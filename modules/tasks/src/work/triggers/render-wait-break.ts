import type { WaitBreak } from '@heynixie/threads';
import { match } from 'ts-pattern';

// Why a task's wait can't start it any more, as the end of a sentence.
export function renderWaitBreak(reason: WaitBreak): string {
  return match(reason)
    .with('match', () => 'what it waits for no longer fits its trigger')
    .with('source-gone', () => 'nothing offers its trigger any more')
    .with('refused', () => 'nixie could not give it what came')
    .with('missed', () => 'its last time came while it might not wait for that trigger')
    .exhaustive();
}
